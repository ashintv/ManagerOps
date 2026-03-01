/**
 * Redis Pub/Sub & Queue channel name constants.
 * Import this file wherever you publish, subscribe, enqueue, or dequeue.
 */
export const CHANNELS = {
    /** Incoming events forwarded from the Slack Events API */
    SLACK_EVENTS: "slack_events",
    /** Queue of Slack messages waiting to be processed by the agent */
    SLACK_QUEUE: "slack_queue",
} as const;

export type Channel = (typeof CHANNELS)[keyof typeof CHANNELS];

// Made with Bob
