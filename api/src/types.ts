/** A single team member stored inside a project record in Redis */
export interface ProjectMember {
    slackId: string;
    slackName: string;
    name?: string;
    role?: string;
    skills: string[];
    specializations: string[];
    experience?: {
        years?: number;
        level?: "junior" | "mid" | "senior" | "lead" | "principal";
        summary?: string;
    };
    timezone?: string;
    availability?: "full-time" | "part-time" | "contract" | "unavailable";
    github?: string;
    email?: string;
}

export interface Credentials {
    token: string;
    repo: string;
    owner: string;
}

/** GitHub credentials stored per Slack channel in Redis */
export interface GitCredentials {
    token: string;
    owner: string;
    repo: string;
}

/** Slack credentials (bot token) stored per channel in Redis */
export interface SlackCredentials {
    token: string;
}

/** Slack event types that get enqueued */
export type SlackEventType =
    | "message"
    | "app_mention"
    | "member_joined_channel"
    | "member_left_channel"
    | "channel_created"
    | "app_home_opened"
    | string;


export interface SlackQueueMessage {
    /** Unique envelope ID from Socket Mode (for deduplication) */
    envelopeId: string;

    /** Inner Slack event type, e.g. "message", "app_mention" */
    eventType: SlackEventType;

    /** Slack user ID of the sender (e.g. "U0AHVQFG90C") */
    userId: string;

    /** Slack channel ID where the event occurred (e.g. "C0AHB41FU79") */
    channelId: string;

    /**
     * Channel type:
     *  - "im"      → Direct Message
     *  - "channel" → Public channel
     *  - "group"   → Private channel / group DM
     *  - "mpim"    → Multi-party DM
     */
    channelType: string;

    /** Human-readable text content of the message (mention tag stripped for app_mention) */
    text: string;

    /** Slack message timestamp (ts), e.g. "1711900000.000100" */
    ts: string;

    /** Thread timestamp — present when the message is part of a thread */
    threadTs?: string;

    /** Workspace / team ID (e.g. "T0AJ53E1N3B") */
    teamId: string;

    /** ISO-8601 timestamp of when this item was enqueued by the bot */
    enqueuedAt: string;

    /** Full raw Slack event payload — kept for any fields not promoted above */
    raw: Record<string, unknown>;
}

/** Task status types */
export type TaskStatus = "pending" | "in_progress" | "blocked" | "review" | "completed" | "cancelled";
export type TaskPriority = "low" | "medium" | "high" | "critical";

/** Task - simple task with assignees and status */
export interface Task {
    _id: string;
    channelId: string;
    title: string;
    description?: string;
    assignedTo: string[]; // Array of User ObjectIds
    status: TaskStatus;
    priority: TaskPriority;
    estimatedHours?: number;
    actualHours?: number;
    dueDate?: string; // ISO date string
    completedAt?: string; // ISO date string
    githubIssueUrl?: string;
    githubIssueNumber?: number;
    tags: string[];
    notes?: string;
    createdAt: string;
    updatedAt: string;
}

/** Populated task with user details */
export interface PopulatedTask extends Omit<Task, 'assignedTo'> {
    assignedTo: ProjectMember[];
}
