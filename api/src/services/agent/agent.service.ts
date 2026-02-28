import { createDeepAgent, type DeepAgent } from "deepagents";
import { ChatOllama } from "@langchain/ollama";
import { randomUUID } from "crypto";
import dotenv from "dotenv";
import { DeepAgentPrompt } from "./agent.prompts.js";
import { ToolService } from "./agent.tools.service.js";
import { MilvusStore } from "./milvus.store.js";
import type { RedisService } from "../redis/redis.service.js";
import type { GitHubService } from "../github/github.service.js";
import type { Credentials, GitCredentials } from "../../types.js";
dotenv.config();

const model = new ChatOllama({
    model: process.env.OLLAMA_MODEL!,
    baseUrl: process.env.OLLAMA_BASE_URL!,
});



export class AgentService {
    private store = new MilvusStore();
    private toolService: ToolService;
    private redis: RedisService;


    //TODO 
    constructor(redis: RedisService, git: GitHubService) {
        this.store.ready.then(() => {
            console.log("[AgentService] Milvus store ready");
        });

        this.toolService = new ToolService(git);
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
        const data: Credentials = JSON.parse(credentials as string);
        return data;
    }


    async createAgent(channel: string): Promise<DeepAgent> {
        await this.store.ready;
        //will pass the tools later
        const cred = await this.LoadCredials(channel);

        //TODO: add the system prompt with incted data
        //FIXME:
        const project: string = JSON.stringify(cred.meta)
        return createDeepAgent({
            model,
            tools: this.toolService.LoadTools(cred.git),
            systemPrompt: DeepAgentPrompt(channel, project),
            store: this.store,
        });

    }


    private async runtime() {

        
        // subscr to pubsub

        // case : simple query -> rag agent

        // case: new info -> make content rich(llm) -> milvus

        // case: actinale -> deep agent



    }



}





