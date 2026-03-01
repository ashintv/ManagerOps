import { createDeepAgent } from "deepagents";
import { ChatOllama } from "@langchain/ollama";
import { randomUUID } from "crypto";
import dotenv from "dotenv";
import { DeepAgentPrompt } from "./agent.prompts.js";
import { ToolService } from "./agent.tools.service.js";
import { MilvusStore } from "./milvus.store.js";
import type { RedisService } from "../redis/redis.service.js";
import { GitHubService } from "../github/github.service.js";
dotenv.config();

const model = new ChatOllama({
    model: process.env.OLLAMA_MODEL!,
    baseUrl: process.env.OLLAMA_BASE_URL!,
});

export class AgentService {
    private store = new MilvusStore();
    private toolService: ToolService;
    private agents = new Map<string, any>();

    constructor(redis: RedisService, githubService: GitHubService) {
        this.toolService = new ToolService(redis, githubService);
    }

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
}

// Made with Bob
