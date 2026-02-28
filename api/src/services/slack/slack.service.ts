import type { Axios } from "axios";
import axios from "axios";
import { LogLevel } from "@slack/web-api";
import { SocketModeClient } from "@slack/socket-mode";
import type { RedisService } from "../redis/redis.service.js";
import { CHANNELS } from "../../config/channels.config.js";

export class Slack {
    private slack: Axios;
    private redis: RedisService;
    private socketClient: SocketModeClient | null = null;

    constructor(redis: RedisService) {
        const token = process.env.SLACK_BOT_TOKEN;
        if (!token) {
            throw new Error("SLACK_BOT_TOKEN environment variable is not set");
        }

        this.slack = axios.create({
            baseURL: "https://slack.com/api/",
            headers: {
                Authorization: `Bearer ${token}`,
                "Content-Type": "application/json",
            },
        });

        this.redis = redis;
    }

    // ─── Channels ─────────────────────────────────────────────────────────────

    async createChannel(name: string, is_private: boolean): Promise<string> {
        try {
            const res = await this.slack.post("/conversations.create", {
                name,
                is_private,
            });
            return JSON.stringify(res.data);
        } catch (error: Error | any) {
            console.error(error);
            return `Error creating channel: ${error}`;
        }
    }

    async addMemberToChannel(channel: string, users: string[]): Promise<string> {
        try {
            const res = await this.slack.post("/conversations.members.add", {
                channel,
                users,
                force: true,
            });
            return JSON.stringify(res.data);
        } catch (error: Error | any) {
            console.error(error);
            return `Error adding member to channel: ${error}`;
        }
    }

    // ─── Event Listener (Socket Mode) ─────────────────────────────────────────

    /**
     * Start the Slack Socket Mode listener.
     * All incoming events are published to the Redis `slack_events` channel.
     *
     * Requires:
     *  - SLACK_APP_TOKEN  (xapp-...)  — Socket Mode app-level token
     */
    async startListener(): Promise<void> {
        const appToken = process.env.SLACK_APP_TOKEN;
        if (!appToken) {
            throw new Error("SLACK_APP_TOKEN environment variable is not set");
        }

        this.socketClient = new SocketModeClient({
            appToken,
            logLevel: LogLevel.DEBUG, // logs every raw WebSocket frame
        });

        // ── Generic event handler ──────────────────────────────────────────────
        // "slack_event" catches ALL incoming Slack events before type-specific handlers.
        // The envelope shape from @slack/socket-mode is: { ack, body, event, context }
        this.socketClient.on("slack_event", async ({ ack, body, event }: {
            ack: (response?: Record<string, unknown>) => Promise<void>;
            body: Record<string, unknown>;
            event: Record<string, unknown> | undefined;
        }) => {
            // Acknowledge receipt immediately to avoid Slack retries
           
            console.log(`[Slack] Event received:`, JSON.stringify(event, null, 2));
            const eventType = (event?.type ?? (body["event"] as Record<string, unknown>)?.type ?? "unknown") as string;
            const eventData = event ?? (body["event"] as Record<string, unknown>) ?? {};

            const payload = {
                type: eventType,
                event: eventData,
                body,
                receivedAt: new Date().toISOString(),
            };

            // Always log the full event
            console.log(`[Slack] ✉ Event [${eventType}]:`, JSON.stringify(eventData, null, 2));
            console.log(`[Slack] 📦 Full body:`, JSON.stringify(body, null, 2));

            try {
                await this.redis.publish(CHANNELS.SLACK_EVENTS, payload);
                console.log(`[Slack] ✔ Published → ${CHANNELS.SLACK_EVENTS}`);
            } catch (err) {
                console.error("[Slack] ✘ Failed to publish event to Redis:", err);
            }

            await ack();
        });

        // ── Connection lifecycle logs ──────────────────────────────────────────
        this.socketClient.on("connected", () => {
            console.log("[Slack] Socket Mode connected");
        });

        this.socketClient.on("disconnected", () => {
            console.warn("[Slack] Socket Mode disconnected");
        });

        this.socketClient.on("error", (err: Error) => {
            console.error("[Slack] Socket Mode error:", err);
        });

        await this.socketClient.start();
        console.log("[Slack] ✔ Event listener started — waiting for events...");
    }

    /**
     * Gracefully stop the Socket Mode listener.
     */
    async stopListener(): Promise<void> {
        if (this.socketClient) {
            await this.socketClient.disconnect();
            this.socketClient = null;
            console.log("[Slack] Event listener stopped");
        }
    }
}

// Made with Bob
