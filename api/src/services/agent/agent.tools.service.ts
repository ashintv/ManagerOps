import dotenv from "dotenv";
import { tool } from "@langchain/core/tools";
import { z } from "zod";
import type { Credentials, GitCredentials, ProjectMember } from "../../types.js";
import { GitHubService } from "../github/github.service.js";
import { MilvusStore } from "./milvus.store.js";
import type { RedisService } from "../redis/redis.service.js";
import type { SlackRawSocket } from "../slack/slack.events.new.js";
import { GitCredentials as GitCredsModel, Channel, User } from "../../db/mongo.js";

dotenv.config();

export class ToolService {

  private redis: RedisService;
  private githubService: GitHubService;
  private slackService: SlackRawSocket;
  private store: MilvusStore;

  constructor(redis: RedisService, githubService: GitHubService, slackService: SlackRawSocket, store?: MilvusStore) {
    this.redis = redis;
    this.githubService = githubService;
    this.slackService = slackService;
    // Accept an externally-created store (shared with AgentService) or create a new one
    this.store = store ?? new MilvusStore();
  }

  // ─── Combined Tool Loader ─────────────────────────────────────────────────

  /**
   * Returns all tools (GitHub + Slack + Search) scoped to the given Slack channel.
   * GitHub credentials are read from MongoDB using the channel as the key.
   * Falls back to environment variables if no credentials are stored in MongoDB.
   *
   * @param channel  Slack channel ID (e.g. "C0AHB41FU79")
   */
  async LoadTools(channel: string) {
    // Credentials are stored in MongoDB GitCredentials collection
    const stored = await GitCredsModel.findOne({ channelId: channel });

    const cred: Credentials = {
      token: stored?.token ?? process.env.GITHUB_TOKEN ?? "",
      owner: stored?.owner ?? process.env.GITHUB_OWNER ?? "",
      repo:  stored?.repo  ?? process.env.GITHUB_REPO  ?? "",
    };

    return [
      ...this.getGitHubTools(cred),
      ...this.getSlackTools(channel),
      this.getSearchDocumentsTool(channel),
      this.getListProjectMembersTool(channel),
    ];
  }

  // ─── GitHub Tools ────────────────────────────────────────────────────────────

  getGitHubTools(cred: Credentials) {

    const createIssueTool = tool(
      async ({ title, body }) => {
        try {
          const issue = await this.githubService.createIssue(cred, title, body);
          return JSON.stringify(issue, null, 2);
        } catch (err) {
          return `Error in createIssue: ${err}`;
        }
      },
      {
        name: "createIssue",
        description: "Create a GitHub issue.",
        schema: z.object({
          title: z.string().describe("Issue title"),
          body: z.string().describe("Issue body / description"),
        }),
      }
    );

    const listPRsTool = tool(
      async ({ state }) => {
        try {
          const prs = await this.githubService.listPullRequests(cred, state);
          return JSON.stringify(prs, null, 2);
        } catch (err) {
          return `Error in listPullRequests: ${err}`;
        }
      },
      {
        name: "listPullRequests",
        description: "List pull requests for the repository.",
        schema: z.object({
          state: z.enum(["open", "closed", "all"]).default("open").describe('PR state filter: "open" | "closed" | "all"'),
        }),
      }
    );

    const listIssuesTool = tool(
      async ({ state }) => {
        try {
          const issues = await this.githubService.listIssues(cred, state);
          return JSON.stringify(issues, null, 2);
        } catch (err) {
          return `Error in listIssues: ${err}`;
        }
      },
      {
        name: "listIssues",
        description: "List GitHub issues.",
        schema: z.object({
          state: z.enum(["open", "closed", "all"]).default("open").describe('Issue state filter: "open" | "closed" | "all"'),
        }),
      }
    );

    const listCommitsTool = tool(
      async ({ branch }) => {
        try {
          const commits = await this.githubService.listCommits(cred, branch);
          return JSON.stringify(commits, null, 2);
        } catch (err) {
          return `Error in listCommits: ${err}`;
        }
      },
      {
        name: "listCommits",
        description: "List recent commits for a branch.",
        schema: z.object({
          branch: z.string().default("main").describe("Branch name (default: main)"),
        }),
      }
    );

    const getRepoInfoTool = tool(
      async () => {
        try {
          const info = await this.githubService.getRepoInfo(cred);
          return JSON.stringify(info, null, 2);
        } catch (err) {
          return `Error in getRepoInfo: ${err}`;
        }
      },
      {
        name: "getRepoInfo",
        description: "Get repository metadata (stars, forks, description, etc.). No input required.",
        schema: z.object({}),
      }
    );

    return [createIssueTool, listPRsTool, listIssuesTool, listCommitsTool, getRepoInfoTool];
  }

  // ─── Slack Tools ─────────────────────────────────────────────────────────────

  /**
   * Returns a set of Slack tools pre-scoped to a specific channel.
   *
   * @param channel  Slack channel ID (e.g. "C0AHB41FU79")
   */
  getSlackTools(channel: string) {

    const listChannelsTool = tool(
      async () => {
        return await this.slackService.listChannels();
      },
      {
        name: "slack_listChannels",
        description: "List all Slack channels the bot has access to. No input required.",
        schema: z.object({}),
      }
    );

    const addMembersTool = tool(
      async ({ users }) => {
        try {
          return await this.slackService.addMembersToChannel(channel, users);
        } catch (err) {
          return `Error in slack_addMembers: ${err}`;
        }
      },
      {
        name: "slack_addMembers",
        description: `Invite one or more users to Slack channel ${channel}.`,
        schema: z.object({
          users: z.array(z.string()).describe('Array of Slack user IDs to invite, e.g. ["U123", "U456"]'),
        }),
      }
    );

    const readHistoryTool = tool(
      async ({ limit }) => {
        try {
          return await this.slackService.getChannelHistory(channel, limit);
        } catch (err) {
          return `Error in slack_readHistory: ${err}`;
        }
      },
      {
        name: "slack_readHistory",
        description: `Read recent message history from Slack channel ${channel}.`,
        schema: z.object({
          limit: z.number().optional().default(20).describe("Number of messages to fetch (default: 20)"),
        }),
      }
    );

    const sendMessageTool = tool(
      async ({ text, threadTs }) => {
        try {
          return await this.slackService.sendMessage(channel, text, threadTs);
        } catch (err) {
          return `Error in slack_sendMessage: ${err}`;
        }
      },
      {
        name: "slack_sendMessage",
        description: `Send a message to Slack channel ${channel}. Use threadTs to reply in a thread.`,
        schema: z.object({
          text: z.string().describe("Message text to send"),
          threadTs: z.string().optional().describe("Thread timestamp to reply in a thread"),
        }),
      }
    );

    const createChannelTool = tool(
      async ({ name, is_private }) => {
        try {
          return await this.slackService.createChannel(name, is_private ?? false);
        } catch (err) {
          return `Error in slack_createChannel: ${err}`;
        }
      },
      {
        name: "slack_createChannel",
        description: "Create a new Slack channel.",
        schema: z.object({
          name: z.string().describe("Channel name (lowercase, no spaces)"),
          is_private: z.boolean().optional().default(false).describe("Whether the channel should be private"),
        }),
      }
    );

    return [listChannelsTool, addMembersTool, readHistoryTool, sendMessageTool, createChannelTool];
  }

  // ─── Project Members Tool ─────────────────────────────────────────────────

  /**
   * Returns a tool that reads the project record from Redis and returns the
   * team.users array for the given channel.
   *
   * Redis key: project:<channelId>  (written by project.route.ts on project creation)
   */
  getListProjectMembersTool(channel: string) {
    return tool(
      async () => {
        try {
          // Fetch project from MongoDB
          const project = await Channel.findOne({ slackChannelId: channel })
            .populate('team.users');

          if (!project) {
            return `No project found for channel ${channel}. Has a project been created yet?`;
          }

          const members = project.team?.users ?? [];

          if (!members.length) {
            return `Project found but no team members are registered for channel ${channel}.`;
          }

          // Format members data
          const formattedMembers = await Promise.all(
            members.map(async (userId: any) => {
              const user = await User.findOne({ slackId: userId });
              if (!user) return null;
              return {
                slackId: user.slackId,
                slackName: user.slackName,
                name: user.name,
                role: user.role,
                skills: user.skills,
                specializations: user.specializations,
                experience: user.experience,
                timezone: user.timezone,
                availability: user.availability,
                github: user.github,
                email: user.email,
              };
            })
          );

          const validMembers = formattedMembers.filter(m => m !== null);
          return JSON.stringify(validMembers, null, 2);
        } catch (err) {
          return `Error loading project members: ${err}`;
        }
      },
      {
        name: "listProjectMembers",
        description:
          `List all team members for the project in Slack channel ${channel}. ` +
          "Returns each member's Slack user ID, name, role, skills, specializations, " +
          "experience level, availability, timezone, and GitHub handle. " +
          "Use this before assigning any task to pick the best-suited team member.",
        schema: z.object({}),
      }
    );
  }

  // ─── Document Search Tool ─────────────────────────────────────────────────

  /**
   * Semantic search over project documents ingested for this channel.
   *
   * @param channel  Slack channel ID used to scope the search
   */
  getSearchDocumentsTool(channel: string) {
    return tool(
      async ({ query, topK }) => {
        try {
          const results = await this.store.searchDocuments(query, channel, topK);
          if (!results.length) return "No relevant documents found.";
          return JSON.stringify(results, null, 2);
        } catch (err) {
          return `Error searching documents: ${err}`;
        }
      },
      {
        name: "searchDocuments",
        description:
          "Search the project documents (README, specs, etc.) for this channel using semantic search. " +
          "Use this whenever the user asks about the project, its features, architecture, or any information " +
          "that might be in the project documentation.",
        schema: z.object({
          query: z.string().describe("Natural-language search query"),
          topK: z.number().optional().default(5).describe("Number of results to return (default: 5)"),
        }),
      }
    );
  }
}

// 
