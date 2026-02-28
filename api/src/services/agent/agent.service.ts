import type { RedisService } from "../redis/redis.service.js";
import { CHANNELS } from "../../config/channels.config.js";

interface SlackEventPayload {
    type: string;
    event: Record<string, unknown>;
    body: Record<string, unknown>;
    receivedAt: string;
}

export class AgentService {
    private redis: RedisService;

    constructor(redis: RedisService) {
        this.redis = redis;
    }

    /**
     * Start listening for Slack events published to Redis.
     * Subscribe to the `slack_events` channel and process each event.
     */
    async start(): Promise<void> {
        console.log(`[Agent] Subscribing to Redis channel: ${CHANNELS.SLACK_EVENTS}`);

        await this.redis.subscribe(CHANNELS.SLACK_EVENTS, (channel, message) => {
            const payload = message as SlackEventPayload;
            console.log(`[Agent] 📨 Received event on [${channel}] type=${payload?.type ?? "unknown"}`);
            console.log(`[Agent] 📋 Event data:`, JSON.stringify(payload?.event, null, 2));

            this.handleEvent(payload).catch((err) => {
                console.error("[Agent] ✘ Error handling event:", err);
            });
        });

        console.log("[Agent] ✔ Listening for Slack events...");
    }

    /**
     * Route and handle an incoming Slack event payload.
     */
    private async handleEvent(payload: SlackEventPayload): Promise<void> {
        const { type, event, body } = payload;

        switch (type) {
            case "message":
                await this.onMessage(event, body);
                break;

            case "app_mention":
                await this.onAppMention(event, body);
                break;

            default:
                console.log(`[Agent] ℹ Unhandled event type: ${type}`);
        }
    }

    private async onMessage(event: Record<string, unknown>, _body: Record<string, unknown>): Promise<void> {
        const text = event["text"] as string | undefined;
        const user = event["user"] as string | undefined;
        const channel = event["channel"] as string | undefined;

        // Ignore bot messages to prevent loops
        if (event["bot_id"]) {
            console.log("[Agent] ⏭ Skipping bot message");
            return;
        }

        console.log(`[Agent] 💬 Message from user=${user} in channel=${channel}: "${text}"`);
        // TODO: add response / processing logic here
    }

    private async onAppMention(event: Record<string, unknown>, _body: Record<string, unknown>): Promise<void> {
        const text = event["text"] as string | undefined;
        const user = event["user"] as string | undefined;
        const channel = event["channel"] as string | undefined;

        console.log(`[Agent] 🔔 App mention from user=${user} in channel=${channel}: "${text}"`);
        // TODO: add agent response logic here
    }
}

// Made with Bob
