
export interface GitCredentials {
    token: string;
    repo: string;
    owner: string;
}

// delete this later
type TODO = any;

export interface Credentials {
    git: GitCredentials
    meta: TODO
}

// ─── Slack Message Queue ──────────────────────────────────────────────────────

/** Slack event types that get enqueued */
export type SlackEventType =
    | "message"
    | "app_mention"
    | "member_joined_channel"
    | "member_left_channel"
    | "channel_created"
    | "app_home_opened"
    | string;

/**
 * Normalised Slack message envelope pushed onto the Redis queue.
 * Every field needed to identify who sent what, where, and when.
 */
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