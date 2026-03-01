/**
 * Redis Pub/Sub & Queue channel name constants.
 * Import this file wherever you publish, subscribe, enqueue, or dequeue.
 */
export const CHANNELS = {
    /** Incoming events forwarded from the Slack Events API (legacy pub/sub — kept for reference) */
    SLACK_EVENTS: "slack_events",

    /**
     * Redis list used as a FIFO queue for all incoming Slack events.
     * Every message/mention/event is pushed here as a SlackQueueMessage JSON blob.
     * Consumers call BLPOP on this key to process events one at a time.
     */
    SLACK_QUEUE: "slack:incoming",
} as const;

export type Channel = (typeof CHANNELS)[keyof typeof CHANNELS];

// Made with Bob
