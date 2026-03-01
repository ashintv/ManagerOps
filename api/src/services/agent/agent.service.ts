import { createDeepAgent, type DeepAgent } from "deepagents";
import { ChatOllama } from "@langchain/ollama";
import dotenv from "dotenv";
import { DeepAgentPrompt } from "./agent.prompts.js";
import { ToolService } from "./agent.tools.service.js";
import { MilvusStore } from "./milvus.store.js";
import type { RedisService } from "../redis/redis.service.js";
import type { GitHubService } from "../github/github.service.js";
import type { Credentials } from "../../types.js";
import type { SlackQueueMessage } from "../../types.js";
import { CHANNELS } from "../../config/channels.config.js";
dotenv.config();

const model = new ChatOllama({
    model: process.env.OLLAMA_MODEL!,
    baseUrl: process.env.OLLAMA_BASE_URL!,
});



export class AgentService {
    private store = new MilvusStore();
    private toolService: ToolService;
    private redis: RedisService;


    /** Cache of agents keyed by channelId — avoids recreating on every message */
    private agentCache = new Map<string, DeepAgent>();

    constructor(redis: RedisService, git: GitHubService) {
        this.store.ready.then(() => {
            console.log("[AgentService] Milvus store ready");
        });

        this.toolService = new ToolService(git, this.store);
        this.redis = redis;
    }


    // alwas return 
    private async LoadCredials(channel: string): Promise<Credentials> {
        const credentials = await this.redis.get(channel);
        if (!credentials) {
            throw new Error(`No credentials found for channel: ${channel}`);
        }


        // always add key
        /**
         *  [Channel]:{
         *      git : {
         *         token: "token",
         *         repo: "repo",
         *         owner: "owner"
         *      },
         * 
         *      milvus : {......}
         *      members: {.......}
         * 
         *      meta: {
         *          desc: "this project focs"
         *          members: { "user1": { "role": "admin" , slack: "asas_user1" } } 
         * 
         *      }
         * 
         *  }
         */
        // redis.get() already JSON.parses — credentials is already the object
        const data: Credentials = credentials as unknown as Credentials;
        return data;
    }


    async createAgent(channel: string): Promise<DeepAgent> {
        await this.store.ready;
        const cred = await this.LoadCredials(channel);
        const project: string = JSON.stringify(cred.meta);
        return createDeepAgent({
            model,
            tools: this.toolService.LoadTools(cred.git, channel),
            systemPrompt: DeepAgentPrompt(channel, project),
            store: this.store,
        });
    }

    /**
     * Ingest a document (README, spec, etc.) into the Milvus vector store.
     *
     * @param text      Full document text / markdown content
     * @param filename  Original filename (e.g. "README.md")
     * @param channelId Slack channel ID to associate the document with
     * @returns         The generated document ID — return this to the frontend
     */
    async ingestDocument(text: string, filename: string, channelId: string): Promise<string> {
        return this.store.ingestDocument(text, filename, channelId);
    }

    /**
     * Semantic search over previously ingested documents.
     *
     * @param query     Natural-language query
     * @param channelId Optional — restrict to a specific Slack channel
     * @param topK      Number of results (default 5)
     */
    async searchDocuments(query: string, channelId?: string, topK = 5) {
        return this.store.searchDocuments(query, channelId, topK);
    }


    /**
     * Blocking runtime loop.
     * Dequeues one SlackQueueMessage at a time from SLACK_QUEUE,
     * gets (or creates) the agent for that channel, and invokes it.
     * Runs forever until the process exits.
     */
    async startRuntime(): Promise<void> {
        console.log("[AgentService] 🚀 Runtime loop started — waiting for messages...");

        while (true) {
            let job: SlackQueueMessage | null = null;

            try {
                // Block for up to 5s waiting for a message
                job = await this.redis.dequeue<SlackQueueMessage>(CHANNELS.SLACK_QUEUE, 5);
            } catch (err) {
                console.error("[AgentService] ✘ dequeue error:", err);
                continue;
            }

            if (!job) continue; // timeout — loop again

            // Only process message / app_mention events (skip join/leave/etc.)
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
                    agent = await this.createAgent(job.channelId);
                    this.agentCache.set(job.channelId, agent);
                    console.log(`[AgentService] ✔ Agent created for channel ${job.channelId}`);
                }

                const result = await agent.invoke({ message: job.text });
                console.log(`[AgentService] ✔ Agent response for ${job.channelId}:`, result);

            } catch (err: any) {
                // If credentials are missing for this channel, skip gracefully
                if (err?.message?.includes("No credentials found")) {
                    console.warn(`[AgentService] ⚠ No credentials for channel ${job.channelId} — skipping`);
                } else {
                    console.error(`[AgentService] ✘ Agent invocation error:`, err);
                }
            }
        }
    }



}





