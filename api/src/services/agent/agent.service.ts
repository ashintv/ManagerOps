import { createDeepAgent } from "deepagents";
import { ChatOllama } from "@langchain/ollama";
import dotenv from "dotenv";
import { DeepAgentPrompt } from "./agent.prompts.js";
import { ToolService } from "./agent.tools.service.js";
import { MilvusStore } from "./milvus.store.js";
import { SlackRawSocket } from "../slack/slack.events.new.js";
import type { RedisService } from "../redis/redis.service.js";
import type { KafkaService } from "../kafka/kafka.service.js";
import type { GitHubService } from "../github/github.service.js";
import type { SlackQueueMessage } from "../../types.js";
import { CHANNELS } from "../../config/channels.config.js";

dotenv.config();

const model = new ChatOllama({
    model: process.env.OLLAMA_MODEL!,
    baseUrl: process.env.OLLAMA_BASE_URL!,
});

export class AgentService {
    private redis: RedisService;
    private kafka: KafkaService | null = null;
    /** Single shared Milvus store — used by both AgentService and ToolService */
    private store: MilvusStore;
    private toolService: ToolService;
    private slackSocket: SlackRawSocket;

    constructor(redis: RedisService, githubService: GitHubService) {
        this.redis = redis;
        this.slackSocket = new SlackRawSocket();
        // Create a single MilvusStore and pass it into ToolService to avoid duplicate connections
        this.store = new MilvusStore();
        this.toolService = new ToolService(redis, githubService, this.slackSocket, this.store);
        this.store.ready.then(() => {
            console.log("[AgentService] Milvus store ready");
        });
    }

    /**
     * Attach a KafkaService so the runtime loop can consume messages from Kafka.
     * Call this after Kafka consumer is connected.
     */
    setKafka(kafka: KafkaService): void {
        this.kafka = kafka;
    }

    // ─── Agent Helpers ────────────────────────────────────────────────────────

    /**
     * Build a fresh agent for the given channel (loads tools + credentials from Redis).
     */
    private async buildAgent(channel: string) {
        await this.store.ready;
        const tools = await this.toolService.LoadTools(channel);
        return createDeepAgent({
            model,
            tools,
            systemPrompt: DeepAgentPrompt(channel),
            store: this.store,
        });
    }

    /**
     * Run the agent for a given channel and user prompt directly (no pre-created agent needed).
     * Used by HTTP routes — builds the agent on the fly, runs it, and returns the response.
     */
    async runAgent(slackChannel: string, userPrompt: string): Promise<string> {
        console.log(`[AgentService] Running agent on channel ${slackChannel}`);
        const agent = await this.buildAgent(slackChannel);
        const query = `[Slack channel: ${slackChannel}]\n${userPrompt}`;
        const result = await agent.invoke({
            messages: [{ role: "user", content: query }],
        });
        const raw = result.messages?.[result.messages.length - 1]?.content ?? "No content found.";
        // content may be a string or an array of content blocks — normalise to string
        const content = typeof raw === "string" ? raw : JSON.stringify(raw);
        console.log(`[AgentService] Agent finished for channel ${slackChannel}.`);
        return content;
    }

    // ─── Document Store ───────────────────────────────────────────────────────

    /**
     * Ingest a document (README, spec, etc.) into the Milvus vector store.
     */
    async ingestDocument(text: string, filename: string, channelId: string): Promise<string> {
        return this.store.ingestDocument(text, filename, channelId);
    }

    /**
     * Semantic search over previously ingested documents.
     */
    async searchDocuments(query: string, channelId?: string, topK = 5) {
        return this.store.searchDocuments(query, channelId, topK);
    }

    // ─── Runtime Loop ─────────────────────────────────────────────────────────

    /**
     * Runtime loop that consumes messages from Kafka.
     * Subscribes to SLACK_QUEUE topic, processes each message,
     * builds a fresh agent for that channel, and invokes it.
     * Sends the agent's reply back to the originating Slack channel/thread.
     */
    async startRuntime(): Promise<void> {
        if (!this.kafka) {
            throw new Error("[AgentService] Kafka not attached. Call setKafka() before startRuntime().");
        }

        console.log("[AgentService] 🚀 Runtime loop started — subscribing to Kafka...");

        // Connect Kafka consumer
        await this.kafka.connectConsumer();

        // Subscribe to the Kafka topic and process messages
        await this.kafka.subscribe(CHANNELS.SLACK_QUEUE, async (message: unknown) => {
            const job = message as SlackQueueMessage;
            console.log(`[AgentService] 📨 Received message from Kafka:`, JSON.stringify(job, null, 2));
            
            // Validate message structure
            if (!job || typeof job !== 'object') {
                console.error(`[AgentService] ❌ Invalid message format:`, message);
                return;
            }

            if (!job.channelId || !job.userId || !job.eventType) {
                console.error(`[AgentService] ❌ Missing required fields in message:`, job);
                return;
            }

            if (
                job.eventType !== "message" &&
                job.eventType !== "app_mention" &&
                job.eventType !== "project_init"
            ) {
                console.log(`[AgentService] ⏭ Skipping event type: ${job.eventType}`);
                return;
            }

            if (!job.text || !job.text.trim()) {
                console.log(`[AgentService] ⏭ Skipping empty message from ${job.userId}`);
                return;
            }

            console.log(`[AgentService] 🔄 Processing [${job.eventType}] from ${job.userId} in ${job.channelId}: "${job.text.substring(0, 100)}${job.text.length > 100 ? '...' : ''}"`);

            try {
                // Build a fresh agent for every message
                console.log(`[AgentService] 🏗️ Building agent for channel ${job.channelId}...`);
                const agent = await this.buildAgent(job.channelId);
                console.log(`[AgentService] ✅ Agent created for channel ${job.channelId}`);
               
                const query = `[Slack channel: ${job.channelId}]\n${job.text}`;
                console.log(`[AgentService] 🤖 Invoking agent with query...`);
                const result = await agent.invoke({
                    messages: [{ role: "user", content: query }],
                });

                // Extract the last assistant message as the reply text (normalise to string)
                const raw = result.messages?.[result.messages.length - 1]?.content ?? "";
                const replyContent: string = typeof raw === "string" ? raw : JSON.stringify(raw);

                if (!replyContent || !replyContent.trim()) {
                    console.warn(`[AgentService] ⚠️ Agent returned empty response for ${job.channelId}`);
                    return;
                }

                console.log(`[AgentService] ✅ Agent response for ${job.channelId}: "${replyContent.substring(0, 100)}${replyContent.length > 100 ? '...' : ''}"`);

                // Send the agent's reply back to Slack (thread if possible)
                const replyTs = job.threadTs ?? job.ts;
                console.log(`[AgentService] 📤 Sending reply to ${job.channelId} (thread: ${replyTs})...`);
                await this.slackSocket.sendMessage(job.channelId, replyContent, replyTs);
                console.log(`[AgentService] ✅ Reply sent successfully to ${job.channelId}`);

            } catch (err: any) {
                console.error(`[AgentService] ❌ Agent invocation error for channel ${job.channelId}:`, err);
                console.error(`[AgentService] 📋 Error stack:`, err.stack);
                
                // Notify the user in Slack that something went wrong
                try {
                    const replyTs = job.threadTs ?? job.ts;
                    const errorMsg = `<@${job.userId}> ⚠️ Sorry, I encountered an error processing your request: ${err.message || 'Unknown error'}. Please try again.`;
                    await this.slackSocket.sendMessage(job.channelId, errorMsg, replyTs);
                    console.log(`[AgentService] 📤 Error notification sent to user`);
                } catch (notifyErr) {
                    console.error(`[AgentService] ❌ Failed to send error notification:`, notifyErr);
                }
            }
        });

        console.log("[AgentService] ✔ Kafka consumer subscribed to topic:", CHANNELS.SLACK_QUEUE);
    }
}

// 
