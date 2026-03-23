import dotenv from "dotenv";
import { tool } from "@langchain/core/tools";
import { z } from "zod";
import type { Credentials, GitCredentials, ProjectMember } from "../../types.js";
import { GitHubService } from "../github/github.service.js";
import { MilvusStore } from "./milvus.store.js";
import type { RedisService } from "../redis/redis.service.js";
import type { SlackRawSocket } from "../slack/slack.events.new.js";
import { GitCredentials as GitCredsModel, Channel, User, Task } from "../../db/mongo.js";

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

    // Get all task tools
    const allTaskTools = this.getTaskTools(channel, cred);

    // Return tools organized by category for granular allocation
    return {
      // Slack tools (Deep Agent only)
      slackTools: [...this.getSlackTools(channel)],
      
      // Documentation (Query Handler, Report Generator)
      searchDocumentsTool: this.getSearchDocumentsTool(channel),
      
      // Team data (Query Handler, Task Allocator, Report Generator)
      listProjectMembersTool: this.getListProjectMembersTool(channel),
      
      // Individual task tools filtered by name
      listTasksTool: this.getToolsByName(allTaskTools, ['listTasks'])[0],
      createTaskTool: this.getToolsByName(allTaskTools, ['createTask'])[0],
      updateTaskTool: this.getToolsByName(allTaskTools, ['updateTask'])[0],
      getTaskHistoryTool: this.getToolsByName(allTaskTools, ['getTaskHistory'])[0],
      getTaskReportTool: this.getToolsByName(allTaskTools, ['getTaskReport'])[0],
      getUserPerformanceTool: this.getToolsByName(allTaskTools, ['getUserPerformance'])[0],
      
      // All task tools together (for backward compatibility)
      taskTools: allTaskTools,
      
      // Legacy GitHub tools (kept for backward compatibility)
      gitTools: [...this.getGitHubTools(cred)],
    };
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


    //no more used a agent is for a channel no need of this tools
    // removed as part of optimization 
    // removed from return array
    // kept as lagacy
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

    // in case of summarization context base questions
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


    // allowed tools for major agent
    return [addMembersTool, readHistoryTool, sendMessageTool];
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

  // ─── Task Management Tools ────────────────────────────────────────────────

  /**
   * Returns tools for managing tasks (create, read, update tasks)
   */
  getTaskTools(channel: string, cred: Credentials) {
    
    const listTasksTool = tool(
      async ({ status, assignedToUserId }) => {
        try {
          const query: any = { channelId: channel };
          
          if (status) {
            query.status = status;
          }
          
          if (assignedToUserId) {
            query.assignedTo = assignedToUserId;
          }
          
          const tasks = await Task.find(query)
            .populate('assignedTo')
            .sort({ createdAt: -1 })
            .lean();
          
          if (!tasks.length) {
            return `No tasks found for channel ${channel}${status ? ` with status: ${status}` : ''}${assignedToUserId ? ` assigned to user: ${assignedToUserId}` : ''}.`;
          }
          
          return JSON.stringify(tasks, null, 2);
        } catch (err) {
          return `Error listing tasks: ${err}`;
        }
      },
      {
        name: "listTasks",
        description: `List all tasks for channel ${channel}. Filter by status or assigned user. Returns task details including assignees, status, priority, and GitHub links.`,
        schema: z.object({
          status: z.enum(['pending', 'in_progress', 'blocked', 'review', 'completed', 'cancelled']).optional().describe('Filter by task status'),
          assignedToUserId: z.string().optional().describe('Filter by assigned user ObjectId'),
        }),
      }
    );

    const createTaskTool = tool(
      async ({ title, description, assignedToUserIds, priority, estimatedHours, dueDate, tags }) => {
        try {
          let githubIssueUrl;
          let githubIssueNumber;
          
          // Step 1: Automatically create GitHub issue
          try {
            const assigneeNames = assignedToUserIds && assignedToUserIds.length > 0
              ? await User.find({ _id: { $in: assignedToUserIds } }).then(users =>
                  users.map(u => u.name || u.slackName).join(', ')
                )
              : 'Unassigned';
            
            const issueBody = `${description || ''}\n\n---\n**Assigned to:** ${assigneeNames}\n**Priority:** ${priority || 'medium'}\n**Estimated Hours:** ${estimatedHours || 'Not specified'}`;
            
            const issue = await this.githubService.createIssue(cred, title, issueBody);
            githubIssueUrl = issue.html_url;
            githubIssueNumber = issue.number;
          } catch (githubErr) {
            console.error(`Failed to create GitHub issue: ${githubErr}`);
            // Continue creating task even if GitHub issue creation fails
          }
          
          // Step 2: Create task in database
          const task = new Task({
            channelId: channel,
            title,
            description,
            assignedTo: assignedToUserIds || [],
            status: 'pending',
            priority: priority || 'medium',
            estimatedHours,
            dueDate: dueDate ? new Date(dueDate) : undefined,
            githubIssueUrl,
            githubIssueNumber,
            tags: tags || [],
          });
          
          await task.save();
          await task.populate('assignedTo');
          
          // Step 3: Send Slack notification
          try {
            const assignedUsers = await User.find({ _id: { $in: assignedToUserIds || [] } });
            const mentions = assignedUsers.map(u => `<@${u.slackId}>`).join(', ');
            
            const priorityEmoji = {
              low: '🟢',
              medium: '🟡',
              high: '🟠',
              critical: '🔴'
            }[priority || 'medium'];
            
            const slackMessage = `✅ *New Task Created*\n\n` +
              `📋 *${title}*\n` +
              `${description ? `${description}\n\n` : ''}` +
              `👤 Assigned to: ${mentions || 'Unassigned'}\n` +
              `${priorityEmoji} Priority: ${priority || 'medium'}\n` +
              `⏱️ Estimated: ${estimatedHours || 'Not specified'} hours\n` +
              `${githubIssueUrl ? `🔗 GitHub Issue: ${githubIssueUrl}\n` : ''}` +
              `${tags && tags.length > 0 ? `🏷️ Tags: ${tags.join(', ')}\n` : ''}`;
            
            await this.slackService.sendMessage(channel, slackMessage);
          } catch (slackErr) {
            console.error(`Failed to send Slack notification: ${slackErr}`);
            // Task is created, notification failure is non-critical
          }
          
          return JSON.stringify({
            success: true,
            message: 'Task created successfully' + (githubIssueUrl ? ' with GitHub issue' : '') + ' and team notified',
            task: task.toObject(),
            githubIssue: githubIssueUrl ? { url: githubIssueUrl, number: githubIssueNumber } : null
          }, null, 2);
        } catch (err) {
          return `Error creating task: ${err}`;
        }
      },
      {
        name: "createTask",
        description: `Create a new task for channel ${channel}. Automatically creates a GitHub issue and sends Slack notification to assigned users. Use this when explicitly asked to create a task.`,
        schema: z.object({
          title: z.string().describe('Task title (will be used for GitHub issue title)'),
          description: z.string().optional().describe('Task description (will be used for GitHub issue body)'),
          assignedToUserIds: z.array(z.string()).optional().describe('Array of User ObjectIds to assign'),
          priority: z.enum(['low', 'medium', 'high', 'critical']).optional().describe('Task priority (default: medium)'),
          estimatedHours: z.number().optional().describe('Estimated hours to complete'),
          dueDate: z.string().optional().describe('Due date in ISO format (e.g., 2024-12-31)'),
          tags: z.array(z.string()).optional().describe('Task tags'),
        }),
      }
    );

    const updateTaskTool = tool(
      async ({ taskId, status, actualHours, notes, assignedToUserIds }) => {
        try {
          const updateData: any = {};
          
          if (status) {
            updateData.status = status;
            if (status === 'completed') {
              updateData.completedAt = new Date();
            }
          }
          
          if (actualHours !== undefined) {
            updateData.actualHours = actualHours;
          }
          
          if (notes !== undefined) {
            updateData.notes = notes;
          }
          
          if (assignedToUserIds !== undefined) {
            updateData.assignedTo = assignedToUserIds;
          }
          
          const task = await Task.findByIdAndUpdate(
            taskId,
            updateData,
            { new: true }
          ).populate('assignedTo');
          
          if (!task) {
            return `Task ${taskId} not found.`;
          }
          
          return JSON.stringify({
            success: true,
            message: `Task updated successfully`,
            task: task.toObject()
          }, null, 2);
        } catch (err) {
          return `Error updating task: ${err}`;
        }
      },
      {
        name: "updateTask",
        description: `Update a task's status, hours, notes, or reassign it to different users in channel ${channel}.`,
        schema: z.object({
          taskId: z.string().describe('Task _id to update'),
          status: z.enum(['pending', 'in_progress', 'blocked', 'review', 'completed', 'cancelled']).optional().describe('New task status'),
          actualHours: z.number().optional().describe('Actual hours spent on the task'),
          notes: z.string().optional().describe('Additional notes about the task'),
          assignedToUserIds: z.array(z.string()).optional().describe('Reassign to these User ObjectIds'),
        }),
      }
    );

    const getTaskReportTool = tool(
      async () => {
        try {
          const allTasks = await Task.find({ channelId: channel });
          const users = await User.find({});
          
          // Calculate workload per user
          const userWorkload: any = {};
          for (const user of users) {
            const userTasks = allTasks.filter(t =>
              t.assignedTo.some((id: any) => id.toString() === user._id.toString()) &&
              t.status !== 'completed' && t.status !== 'cancelled'
            );
            
            userWorkload[user.slackName] = {
              userId: user._id,
              slackId: user.slackId,
              activeTasks: userTasks.length,
              totalEstimatedHours: userTasks.reduce((sum, t) => sum + (t.estimatedHours || 0), 0),
              tasks: userTasks.map(t => ({
                id: t._id,
                title: t.title,
                status: t.status,
                priority: t.priority,
                estimatedHours: t.estimatedHours
              }))
            };
          }
          
          const summary = {
            total: allTasks.length,
            byStatus: {
              pending: allTasks.filter(t => t.status === 'pending').length,
              in_progress: allTasks.filter(t => t.status === 'in_progress').length,
              blocked: allTasks.filter(t => t.status === 'blocked').length,
              review: allTasks.filter(t => t.status === 'review').length,
              completed: allTasks.filter(t => t.status === 'completed').length,
              cancelled: allTasks.filter(t => t.status === 'cancelled').length,
            },
            byPriority: {
              low: allTasks.filter(t => t.priority === 'low').length,
              medium: allTasks.filter(t => t.priority === 'medium').length,
              high: allTasks.filter(t => t.priority === 'high').length,
              critical: allTasks.filter(t => t.priority === 'critical').length,
            },
            totalEstimatedHours: allTasks.reduce((sum, t) => sum + (t.estimatedHours || 0), 0),
            totalActualHours: allTasks.reduce((sum, t) => sum + (t.actualHours || 0), 0),
            completionRate: allTasks.length > 0
              ? Math.round((allTasks.filter(t => t.status === 'completed').length / allTasks.length) * 100)
              : 0,
            userWorkload
          };
          
          return JSON.stringify(summary, null, 2);
        } catch (err) {
          return `Error generating task report: ${err}`;
        }
      },
      {
        name: "getTaskReport",
        description: `Generate a comprehensive task report for channel ${channel}. Shows task counts by status/priority, completion rate, and workload per user. Use this to understand project status and make intelligent task allocation decisions.`,
        schema: z.object({}),
      }
    );

    const getTaskHistoryTool = tool(
      async ({ userId, limit }) => {
        try {
          const query: any = {
            channelId: channel,
            status: 'completed'
          };
          
          if (userId) {
            query.assignedTo = userId;
          }
          
          const completedTasks = await Task.find(query)
            .populate('assignedTo')
            .sort({ completedAt: -1 })
            .limit(limit || 20)
            .lean();
          
          if (!completedTasks.length) {
            return `No completed tasks found${userId ? ` for user ${userId}` : ''}.`;
          }
          
          return JSON.stringify(completedTasks, null, 2);
        } catch (err) {
          return `Error fetching task history: ${err}`;
        }
      },
      {
        name: "getTaskHistory",
        description: `Get history of completed tasks for channel ${channel}. Optionally filter by user to see their completed work. Shows what has been accomplished.`,
        schema: z.object({
          userId: z.string().optional().describe('Filter by User ObjectId to see their completed tasks'),
          limit: z.number().optional().default(20).describe('Number of tasks to return (default: 20)'),
        }),
      }
    );

    const getUserPerformanceTool = tool(
      async ({ userId }) => {
        try {
          const user = await User.findById(userId);
          if (!user) {
            return `User ${userId} not found.`;
          }
          
          const allUserTasks = await Task.find({
            channelId: channel,
            assignedTo: userId
          });
          
          const completedTasks = allUserTasks.filter(t => t.status === 'completed');
          const activeTasks = allUserTasks.filter(t =>
            t.status !== 'completed' && t.status !== 'cancelled'
          );
          
          const totalEstimated = completedTasks.reduce((sum, t) => sum + (t.estimatedHours || 0), 0);
          const totalActual = completedTasks.reduce((sum, t) => sum + (t.actualHours || 0), 0);
          
          const performance = {
            user: {
              id: user._id,
              slackId: user.slackId,
              name: user.name || user.slackName,
              skills: user.skills,
              experience: user.experience
            },
            taskStats: {
              total: allUserTasks.length,
              completed: completedTasks.length,
              active: activeTasks.length,
              completionRate: allUserTasks.length > 0
                ? Math.round((completedTasks.length / allUserTasks.length) * 100)
                : 0
            },
            timeStats: {
              totalEstimatedHours: totalEstimated,
              totalActualHours: totalActual,
              efficiency: totalEstimated > 0
                ? Math.round((totalEstimated / totalActual) * 100)
                : 0,
              averageTaskTime: completedTasks.length > 0
                ? Math.round(totalActual / completedTasks.length)
                : 0
            },
            currentWorkload: {
              activeTasks: activeTasks.length,
              estimatedHoursRemaining: activeTasks.reduce((sum, t) => sum + (t.estimatedHours || 0), 0),
              tasksByStatus: {
                pending: activeTasks.filter(t => t.status === 'pending').length,
                in_progress: activeTasks.filter(t => t.status === 'in_progress').length,
                blocked: activeTasks.filter(t => t.status === 'blocked').length,
                review: activeTasks.filter(t => t.status === 'review').length
              }
            },
            recentCompletions: completedTasks
              .sort((a, b) => (b.completedAt?.getTime() || 0) - (a.completedAt?.getTime() || 0))
              .slice(0, 5)
              .map(t => ({
                id: t._id,
                title: t.title,
                completedAt: t.completedAt,
                actualHours: t.actualHours,
                priority: t.priority
              }))
          };
          
          return JSON.stringify(performance, null, 2);
        } catch (err) {
          return `Error fetching user performance: ${err}`;
        }
      },
      {
        name: "getUserPerformance",
        description: `Get detailed performance metrics for a specific user in channel ${channel}. Shows completion rate, time efficiency, current workload, and recent completions. Use this to understand user capacity before assigning new tasks.`,
        schema: z.object({
          userId: z.string().describe('User ObjectId to analyze'),
        }),
      }
    );

    return [
      listTasksTool,
      createTaskTool,
      updateTaskTool,
      getTaskHistoryTool,
      getTaskReportTool,
      getUserPerformanceTool
    ];
  }

  // ─── Tool Filtering Helpers ───────────────────────────────────────────────

  /**
   * Get specific tools by name from task tools array
   */
  private getToolsByName(tools: any[], names: string[]) {
    return tools.filter(tool => names.includes(tool.name));
  }

  /**
   * Get read-only task tools (for Query Handler and Report Generator)
   */
  getReadOnlyTaskTools(channel: string, cred: Credentials) {
    const allTaskTools = this.getTaskTools(channel, cred);
    return this.getToolsByName(allTaskTools, [
      'listTasks',
      'getTaskHistory',
      'getTaskReport',
      'getUserPerformance'
    ]);
  }

  /**
   * Get write task tools (for Task Allocator)
   */
  getWriteTaskTools(channel: string, cred: Credentials) {
    const allTaskTools = this.getTaskTools(channel, cred);
    return this.getToolsByName(allTaskTools, [
      'createTask',
      'updateTask'
    ]);
  }

  /**
   * Get analytics tools (for Task Allocator and Report Generator)
   */
  getAnalyticsTools(channel: string, cred: Credentials) {
    const allTaskTools = this.getTaskTools(channel, cred);
    return this.getToolsByName(allTaskTools, [
      'getTaskReport',
      'getUserPerformance'
    ]);
  }
}

//
