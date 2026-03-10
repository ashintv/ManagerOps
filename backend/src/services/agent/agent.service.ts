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
import { createLogger } from "../../utils/logger.js";

dotenv.config();

const logger = createLogger("Agent");

const model = new ChatOllama({
    model: process.env.OLLAMA_MODEL!,
    baseUrl: process.env.OLLAMA_BASE_URL!,
    think:true
});

export class AgentService {
    private redis: RedisService;
    private kafka: KafkaService | null = null;
    private store: MilvusStore;
    private toolService: ToolService;
    private slackSocket: SlackRawSocket;

    constructor(redis: RedisService, githubService: GitHubService) {
        this.redis = redis;
        this.slackSocket = new SlackRawSocket();
        this.store = new MilvusStore();
        this.toolService = new ToolService(redis, githubService, this.slackSocket, this.store);
        this.store.ready.then(() => {
            logger.info("Milvus store ready");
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
        logger.info(`Running agent on channel ${slackChannel}`);
        const agent = await this.buildAgent(slackChannel);
        const query = `[Slack channel: ${slackChannel}]\n${userPrompt}`;
        const result = await agent.invoke({
            messages: [{ role: "user", content: query }],
        });
        const raw = result.messages?.[result.messages.length - 1]?.content ?? "No content found.";
        // content may be a string or an array of content blocks — normalise to string
        const content = typeof raw === "string" ? raw : JSON.stringify(raw);
        logger.info(`Agent finished for channel ${slackChannel}`);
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
            throw new Error("Kafka not attached. Call setKafka() before startRuntime().");
        }

        logger.info("🚀 Runtime loop started — subscribing to Kafka...");

        // Connect Kafka consumer
        await this.kafka.connectConsumer();

        // Subscribe to the Kafka topic and process messages
        await this.kafka.subscribe(CHANNELS.SLACK_QUEUE, async (message: unknown) => {
            const job = message as SlackQueueMessage;
            logger.debug("📨 Received message from Kafka", job);
            
            // Validate message structure
            if (!job || typeof job !== 'object') {
                logger.error("❌ Invalid message format", message);
                return;
            }

            if (!job.channelId || !job.userId || !job.eventType) {
                logger.error("❌ Missing required fields in message", job);
                return;
            }

            // CRITICAL: Skip bot messages to prevent infinite loops
            if (job.raw?.bot_id || job.raw?.bot_profile) {
                logger.debug(`⏭ Skipping bot message (bot_id: ${job.raw.bot_id})`);
                return;
            }

            if (
                job.eventType !== "message" &&
                job.eventType !== "app_mention" &&
                job.eventType !== "project_init"
            ) {
                logger.debug(`⏭ Skipping event type: ${job.eventType}`);
                return;
            }

            if (!job.text || !job.text.trim()) {
                logger.debug(`⏭ Skipping empty message from ${job.userId}`);
                return;
            }

            logger.info(`🔄 Processing [${job.eventType}] from ${job.userId} in ${job.channelId}: "${job.text.substring(0, 100)}${job.text.length > 100 ? '...' : ''}"`);

            try {
                // Build a fresh agent for every message
                logger.info(`🏗️ Building agent for channel ${job.channelId}...`);
                const agent = await this.buildAgent(job.channelId);
                logger.info(`✅ Agent created for channel ${job.channelId}`);
               
                // Include thread context in the query so the agent can reply in the thread
                const threadInfo = job.threadTs ? `\nReply in thread using threadTs: ${job.threadTs}` : `\nReply to message with ts: ${job.ts}`;
                const query = `[Slack channel: ${job.channelId}]\n[User: <@${job.userId}>]\n${threadInfo}\n\nUser message: ${job.text}`;
                
                logger.info("🤖 Invoking agent...");
                const result = await agent.invoke({
                    messages: [{ role: "user", content: query }],
                });

                logger.info(`✅ Agent completed execution for ${job.channelId}`);
                logger.debug("📋 Result messages", result.messages?.map((m: any) => ({ role: m.role || m._getType?.(), content: typeof m.content === 'string' ? m.content.substring(0, 100) : m.content })));

                // The agent should use the slack_sendMessage tool to respond
                // We don't manually send messages here - the tool handles it

            } catch (err: any) {
                logger.error(`❌ Agent invocation error for channel ${job.channelId}`, err);
                
                // Notify the user in Slack that something went wrong
                try {
                    const replyTs = job.threadTs ?? job.ts;
                    const errorMsg = `<@${job.userId}> ⚠️ Sorry, I encountered an error processing your request: ${err.message || 'Unknown error'}. Please try again.`;
                    await this.slackSocket.sendMessage(job.channelId, errorMsg, replyTs);
                    logger.info("📤 Error notification sent to user");
                } catch (notifyErr) {
                    logger.error("❌ Failed to send error notification", notifyErr);
                }
            }
        });

        logger.info("✔ Kafka consumer subscribed to topic: " + CHANNELS.SLACK_QUEUE);
    }
}

// 
