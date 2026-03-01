import { createDeepAgent } from "deepagents";
import { ChatOllama } from "@langchain/ollama";
import dotenv from "dotenv";
import { DeepAgentPrompt } from "./agent.prompts.js";
import { ToolService } from "./agent.tools.service.js";
import { MilvusStore } from "./milvus.store.js";
import { SlackRawSocket } from "../slack/slack.events.new.js";
import type { RedisService } from "../redis/redis.service.js";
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
     * Blocking runtime loop.
     * Dequeues one SlackQueueMessage at a time from SLACK_QUEUE,
     * builds a fresh agent for that channel, and invokes it.
     * Sends the agent's reply back to the originating Slack channel/thread.
     * Runs forever until the process exits.
     */
    async startRuntime(): Promise<void> {
        console.log("[AgentService] 🚀 Runtime loop started — waiting for messages...");

        while (true) {
            let job: SlackQueueMessage | null = null;

            try {
                job = await this.redis.dequeue<SlackQueueMessage>(CHANNELS.SLACK_QUEUE, 5);
            } catch (err) {
                console.error("[AgentService] ✘ dequeue error:", err);
                continue;
            }

            if (!job) continue; // timeout — loop again

            // Only process message, app_mention, and project_init events
            if (
                job.eventType !== "message" &&
                job.eventType !== "app_mention" &&
                job.eventType !== "project_init"
            ) {
                console.log(`[AgentService] ⏭ Skipping event type: ${job.eventType}`);
                continue;
            }

            if (!job.text.trim()) continue; // empty message

            console.log(`[AgentService] 📨 Processing [${job.eventType}] from ${job.userId} in ${job.channelId}: "${job.text}"`);

            try {
                // Build a fresh agent for every message
                const agent = await this.buildAgent(job.channelId);
                console.log(`[AgentService] ✔ Agent created for channel ${job.channelId}`);

                const query = `[Slack channel: ${job.channelId}]\n${job.text}`;
                const result = await agent.invoke({
                    messages: [{ role: "user", content: query }],
                });

                // Extract the last assistant message as the reply text (normalise to string)
                const raw = result.messages?.[result.messages.length - 1]?.content ?? "";
                const replyContent: string = typeof raw === "string" ? raw : JSON.stringify(raw);

                console.log(`[AgentService] ✔ Agent response for ${job.channelId}:`, replyContent);

                // Send the agent's reply back to Slack (thread if possible)
                if (replyContent.trim()) {
                    const replyTs = job.threadTs ?? job.ts;
                    await this.slackSocket.sendMessage(job.channelId, replyContent, replyTs);
                    console.log(`[AgentService] ✉ Reply sent to ${job.channelId} (thread: ${replyTs})`);
                }

            } catch (err: any) {
                console.error(`[AgentService] ✘ Agent invocation error:`, err);
                // Notify the user in Slack that something went wrong
                try {
                    const replyTs = job.threadTs ?? job.ts;
                    await this.slackSocket.sendMessage(
                        job.channelId,
                        `<@${job.userId}> ⚠️ Sorry, I encountered an error processing your request. Please try again.`,
                        replyTs
                    );
                } catch { /* best-effort */ }
            }
        }
    }
}

// Made with Bob
