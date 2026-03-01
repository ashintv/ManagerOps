import type { GitCredentials } from "../../types.js";
import { GitHubService } from "../github/github.service.js";
import type { MilvusStore } from "./milvus.store.js";

export class ToolService {

  private githubService: GitHubService;
  private store: MilvusStore;

  constructor(githubService: GitHubService, store: MilvusStore) {
    this.githubService = githubService;
    this.store = store;
  }

  /**
   * Load all tools for the agent.
   * @param cred      GitHub credentials for the channel
   * @param channelId Slack channel ID — used to scope document search to this channel
   */
  LoadTools(cred: GitCredentials, channelId: string) {

    const createIssueTool = {
      name: "createIssue",
      description: "Create a GitHub issue. Expects JSON: {title: string, body: string}",
      func: async (input: string) => {
        try {
          const { title, body } = JSON.parse(input);
          const issue = await this.githubService.createIssue(cred, title, body);
          return JSON.stringify(issue, null, 2);
        } catch (err) {
          return `Error parsing input for createIssue: ${err}`;
        }
      },
    };

    const listPRsTool = {
      name: "listPullRequests",
      description: "List pull requests for the repository. Expects: state (open/closed/all)",
      func: async (input: string) => {
        const state = input.toLowerCase();
        const prs = await this.githubService.listPullRequests(cred, state as "open" | "closed" | "all");
        return JSON.stringify(prs, null, 2);
      },
    };

    /**
     * Semantic search over project documents ingested for this channel.
     * Expects JSON: { query: string, topK?: number }
     */
    const searchDocumentsTool = {
      name: "searchDocuments",
      description:
        "Search the project documents (README, specs, etc.) for this channel using semantic search. " +
        "Use this whenever the user asks about the project, its features, architecture, or any information " +
        "that might be in the project documentation. " +
        "Expects JSON: { query: string, topK?: number }",
      func: async (input: string) => {
        try {
          const { query, topK = 5 } = JSON.parse(input);
          const results = await this.store.searchDocuments(query, channelId, topK);
          if (!results.length) return "No relevant documents found.";
          return JSON.stringify(results, null, 2);
        } catch (err) {
          return `Error searching documents: ${err}`;
        }
      },
    };

    return [createIssueTool, listPRsTool, searchDocumentsTool];
  }
}

// Made with Bob
