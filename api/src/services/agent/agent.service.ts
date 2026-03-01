import { createDeepAgent } from "deepagents";
import { ChatOllama } from "@langchain/ollama";
import { randomUUID } from "crypto";
import dotenv from "dotenv";
import { DeepAgentPrompt } from "./agent.prompts.js";
import { ToolService } from "./agent.tools.service.js";
import { MilvusStore } from "./milvus.store.js";
import { SlackRawSocket } from "../slack/slack.events.new.js";
import type { RedisService } from "../redis/redis.service.js";
import type { GitHubService } from "../github/github.service.js";
import type { GitCredentials, SlackQueueMessage } from "../../types.js";
import { CHANNELS } from "../../config/channels.config.js";

dotenv.config();

const model = new ChatOllama({
    model: process.env.OLLAMA_MODEL!,
    baseUrl: process.env.OLLAMA_BASE_URL!,
});

export class AgentService {
    private redis: RedisService;
    private store = new MilvusStore();
    private toolService: ToolService;

    /** Cache of agents keyed by channelId — avoids recreating on every message */
    private agentCache = new Map<string, any>();

    /** Named agents created via HTTP (keyed by agentId UUID) */
    private agents = new Map<string, any>();

    constructor(redis: RedisService, githubService: GitHubService) {
        this.redis = redis;
        this.toolService = new ToolService(redis, githubService, new SlackRawSocket());
        this.store.ready.then(() => {
            console.log("[AgentService] Milvus store ready");
        });
    }

    // ─── Credential Loader ────────────────────────────────────────────────────

    /**
     * Load GitHub credentials for a channel from Redis.
     * Falls back to environment variables if nothing is stored.
     */
    private async loadCredentials(channel: string): Promise<GitCredentials> {
        const stored = await this.redis.get<GitCredentials>(channel);
        return {
            token: stored?.token ?? process.env.GITHUB_TOKEN ?? "",
            owner: stored?.owner ?? process.env.GITHUB_OWNER ?? "",
            repo:  stored?.repo  ?? process.env.GITHUB_REPO  ?? "",
        };
    }

    // ─── Agent Lifecycle ──────────────────────────────────────────────────────

    /**
     * Create a named agent (keyed by UUID) for use via HTTP routes.
     */
    async createAgent(channel: string): Promise<{ agentId: string }> {
        await this.store.ready;
        const tools = await this.toolService.LoadTools(channel);
        const agent = createDeepAgent({
            model,
            tools,
            systemPrompt: DeepAgentPrompt(),
            store: this.store,
        });
        const agentId = randomUUID();
        this.agents.set(agentId, agent);
        console.log(`[AgentService] Agent created: ${agentId}`);
        return { agentId };
    }

    getAgentStatus(agentId: string): { exists: boolean; agentId: string } {
        return { agentId, exists: this.agents.has(agentId) };
    }

    async runAgent(agentId: string, slackChannel: string, userPrompt: string): Promise<string> {
        const agent = this.agents.get(agentId);
        if (!agent) throw new Error(`Agent not found: ${agentId}`);
        console.log(`[AgentService] Running agent ${agentId} on channel ${slackChannel}`);
        const query = `[Slack channel: ${slackChannel}]\n${userPrompt}`;
        const result = await agent.invoke({
            messages: [{ role: "user", content: query }],
        });
        const content = result.messages?.[result.messages.length - 1]?.content ?? "No content found.";
        console.log(`[AgentService] Agent ${agentId} finished.`);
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
     * gets (or creates) the cached agent for that channel, and invokes it.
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

            // Only process message / app_mention events
            if (job.eventType !== "message" && job.eventType !== "app_mention") {
                console.log(`[AgentService] ⏭ Skipping event type: ${job.eventType}`);
                continue;
            }

            if (!job.text.trim()) continue; // empty message

            console.log(`[AgentService] 📨 Processing [${job.eventType}] from ${job.userId} in ${job.channelId}: "${job.text}"`);

            try {
                // Get cached agent or create a new one for this channel
                let agent = this.agentCache.get(job.channelId);
                if (!agent) {
                    await this.store.ready;
                    const tools = await this.toolService.LoadTools(job.channelId);
                    agent = createDeepAgent({
                        model,
                        tools,
                        systemPrompt: DeepAgentPrompt(),
                        store: this.store,
                    });
                    this.agentCache.set(job.channelId, agent);
                    console.log(`[AgentService] ✔ Agent created for channel ${job.channelId}`);
                }

                const query = `[Slack channel: ${job.channelId}]\n${job.text}`;
                const result = await agent.invoke({
                    messages: [{ role: "user", content: query }],
                });
                console.log(`[AgentService] ✔ Agent response for ${job.channelId}:`, result);

            } catch (err: any) {
                console.error(`[AgentService] ✘ Agent invocation error:`, err);
            }
        }
    }
}

// Made with Bob
