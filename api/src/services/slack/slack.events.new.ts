import WebSocket from "ws";
import axios, { type AxiosInstance } from "axios";
import dotenv from "dotenv";
import type { KafkaService } from "../kafka/kafka.service.js";
import type { SlackQueueMessage } from "../../types.js";
import { CHANNELS } from "../../config/channels.config.js";
dotenv.config();

/**
 * SlackRawSocket
 *
 * Handles everything Slack:
 *  - Real-time event listener via Socket Mode (raw WebSocket)
 *  - Responds to WebSocket-level ping frames (handled by ws library automatically)
 *  - Responds to Slack application-level "ping" JSON frames
 *  - Deduplication: tracks processed envelope IDs to avoid double-handling on reconnect
 *  - Auto-reconnect with exponential back-off on close/error
 *  - HTTP API helpers: send messages, read history, manage channels
 *  - Enqueues incoming message/app_mention events to Kafka topic for agent processing
 *  - Filters out bot messages and LLM responses
 */
export class SlackRawSocket {
    private ws: WebSocket | null = null;
    private appToken: string;
    private http: AxiosInstance;
    private kafka: KafkaService | null = null;
    private botUserId: string;

    // Reconnect state
    private reconnectDelay = 1_000;   // starts at 1s, doubles each attempt
    private readonly maxReconnectDelay = 30_000;
    private reconnectTimer?: NodeJS.Timeout;
    private stopping = false;

    // Deduplication: rolling window of last 500 envelope IDs
    private seenEnvelopes = new Set<string>();
    private seenQueue: string[] = [];
    private readonly MAX_SEEN = 500;

    constructor() {
        if (!process.env.SLACK_APP_TOKEN) throw new Error("SLACK_APP_TOKEN not set");
        if (!process.env.SLACK_BOT_TOKEN) throw new Error("SLACK_BOT_TOKEN not set");
        if (!process.env.SLACK_BOT_USER_ID) throw new Error("SLACK_BOT_USER_ID not set");

        this.appToken = process.env.SLACK_APP_TOKEN;
        this.botUserId = process.env.SLACK_BOT_USER_ID;

        this.http = axios.create({
            baseURL: "https://slack.com/api/",
            headers: {
                Authorization: `Bearer ${process.env.SLACK_BOT_TOKEN}`,
                "Content-Type": "application/json",
            },
        });
    }

    /**
     * Attach a KafkaService so incoming events can be enqueued to Kafka topic.
     * Call this after Kafka producer is connected (i.e. after kafka.connectProducer()).
     */
    setKafka(kafka: KafkaService): void {
        this.kafka = kafka;
    }

    // ─── Socket Mode (WebSocket) ───────────────────────────────────────────────

    /** Get a fresh WebSocket URL via apps.connections.open */
    private async getWebSocketUrl(): Promise<string> {
        const response = await axios.post(
            "https://slack.com/api/apps.connections.open",
            new URLSearchParams(),
            {
                headers: {
                    Authorization: `Bearer ${this.appToken}`,
                    "Content-Type": "application/x-www-form-urlencoded",
                },
            }
        );
        if (!response.data.ok) {
            throw new Error(`apps.connections.open failed: ${JSON.stringify(response.data)}`);
        }
        return response.data.url;
    }

    /** Connect (or reconnect) to Slack via Socket Mode WebSocket */
    async start() {
        if (this.stopping) return;

        let url: string;
        try {
            url = await this.getWebSocketUrl();
        } catch (err) {
            console.error("[Slack] ✘ Could not get WebSocket URL:", err);
            this.scheduleReconnect();
            return;
        }

        console.log("[Slack] Connecting to:", url);

        // autoPong: true makes the ws library automatically respond to WS-level pings
        this.ws = new WebSocket(url, { autoPong: true });

        this.ws.on("open", () => {
            console.log("[Slack] ✅ WebSocket connected");
            this.reconnectDelay = 1_000; // reset back-off on successful connect
        });

        this.ws.on("message", async (data) => {
            try {
                const frame = JSON.parse(data.toString());
                await this.handleFrame(frame);
            } catch (err) {
                console.error("[Slack] ✘ Failed to parse message:", err);
            }
        });

        this.ws.on("close", (code, reason) => {
            console.warn(`[Slack] ❌ WebSocket closed (${code}): ${reason?.toString() ?? ""}`);
            if (!this.stopping) this.scheduleReconnect();
        });

        this.ws.on("error", (err) => {
            // 'close' fires after 'error', reconnect is handled there
            console.error("[Slack] WebSocket error:", err.message);
        });
    }

    /** Handle a single Socket Mode frame */
    private async handleFrame(frame: any) {
        const { type, envelope_id, payload, accepts_response_payload } = frame;

        switch (type) {
            case "hello":
                console.log("[Slack] 👋 Hello received");
                break;

            case "disconnect":
                console.warn("[Slack] ⚠ Disconnect requested:", frame.reason);
                this.ws?.close();
                break;

            // Slack application-level ping (rare, but must be handled)
            case "ping":
                if (this.ws?.readyState === WebSocket.OPEN) {
                    this.ws.send(JSON.stringify({ envelope_id, type: "pong" }));
                }
                break;

            case "events_api":
            case "interactive":
            case "slash_commands": {
                // Deduplicate: skip if we've already processed this envelope
                if (envelope_id && this.seenEnvelopes.has(envelope_id)) {
                    console.log(`[Slack] ⏭ Duplicate envelope skipped: ${envelope_id}`);
                    await this.ack(envelope_id); // still ACK so Slack doesn't retry
                    break;
                }
                if (envelope_id) this.trackEnvelope(envelope_id);

                // ACK immediately (Slack requires ACK within 3s)
                await this.ack(envelope_id);

                // Process asynchronously — errors won't affect the ACK
                this.processEvent(payload, envelope_id).catch((err) =>
                    console.error("[Slack] ✘ processEvent error:", err)
                );
                break;
            }

            default:
                // Silently ignore unknown frame types
                break;
        }
    }

    /** ACK a Socket Mode envelope */
    private async ack(envelopeId: string) {
        if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
        this.ws.send(JSON.stringify({ envelope_id: envelopeId }));
        console.log("[Slack] ✔ ACK sent:", envelopeId);
    }

    /** Track an envelope ID for deduplication (rolling window of MAX_SEEN) */
    private trackEnvelope(id: string) {
        this.seenEnvelopes.add(id);
        this.seenQueue.push(id);
        if (this.seenQueue.length > this.MAX_SEEN) {
            const oldest = this.seenQueue.shift()!;
            this.seenEnvelopes.delete(oldest);
        }
    }

    // ─── Reconnect ─────────────────────────────────────────────────────────────

    private scheduleReconnect() {
        if (this.reconnectTimer) return;
        console.log(`[Slack] 🔄 Reconnecting in ${this.reconnectDelay / 1000}s...`);
        this.reconnectTimer = setTimeout(async () => {
            this.reconnectTimer = undefined;
            await this.start();
        }, this.reconnectDelay);
        // Exponential back-off, capped at maxReconnectDelay
        this.reconnectDelay = Math.min(this.reconnectDelay * 2, this.maxReconnectDelay);
    }

    // ─── Event Processing ──────────────────────────────────────────────────────

    /** Route a Slack event payload to the correct handler */
    private async processEvent(payload: any, envelopeId: string) {
        const eventType = payload?.type ?? "unknown";
        const innerEvent = payload?.event ?? payload;
        const innerType = innerEvent?.type ?? eventType;
        const teamId: string = payload?.team_id ?? innerEvent?.team ?? "";

        console.log(`[Slack] 🔥 Event type: ${eventType} | inner: ${innerType}`);
        console.log(`[Slack] 📦 Payload:`, JSON.stringify(innerEvent, null, 2));

        switch (innerType) {
            // ── Message (DM, group, channel) ───────────────────────────────────
            case "message": {
                // Skip system subtypes (channel_join, message_changed, etc.)
                if (innerEvent.subtype) {
                    console.log(`[Slack] ⏭ Skipping message with subtype: ${innerEvent.subtype}`);
                    break;
                }
                
                // Skip bot messages (critical to prevent loops)
                if (innerEvent.bot_id || innerEvent.bot_profile) {
                    console.log(`[Slack] ⏭ Skipping bot message from bot_id: ${innerEvent.bot_id}`);
                    break;
                }

                const user: string = innerEvent.user ?? "";
                const text: string = innerEvent.text ?? "";
                const channel: string = innerEvent.channel ?? "";
                const channelType: string = innerEvent.channel_type ?? "";
                const ts: string = innerEvent.ts ?? "";
                const threadTs: string | undefined = innerEvent.thread_ts;

                // Additional safety check - skip if no user (bot messages sometimes lack user field)
                if (!user) {
                    console.log(`[Slack] ⏭ Skipping message with no user field`);
                    break;
                }

                // CRITICAL: Skip if user is the bot itself
                if (user === this.botUserId) {
                    console.log(`[Slack] ⏭ Skipping message from bot user: ${user}`);
                    break;
                }

                console.log(`[Slack] 💬 Message from ${user} in ${channel} [${channelType}]: ${text}`);

                // Enqueue to SLACK_QUEUE for agent processing
                await this.enqueueMessage({
                    envelopeId,
                    eventType: "message",
                    userId: user,
                    channelId: channel,
                    channelType,
                    text,
                    ts,
                    threadTs,
                    teamId,
                    enqueuedAt: new Date().toISOString(),
                    raw: innerEvent,
                });
                break;
            }

            // ── Bot @mentioned in a channel ────────────────────────────────────
            case "app_mention": {
                // Skip bot messages (shouldn't happen, but safety first)
                if (innerEvent.bot_id || innerEvent.bot_profile) {
                    console.log(`[Slack] ⏭ Skipping bot app_mention from bot_id: ${innerEvent.bot_id}`);
                    break;
                }

                const user: string = innerEvent.user ?? "";
                const rawText: string = innerEvent.text ?? "";
                const channel: string = innerEvent.channel ?? "";
                const ts: string = innerEvent.ts ?? "";
                const threadTs: string | undefined = innerEvent.thread_ts;

                // Skip if no user or if user is the bot itself
                if (!user || user === this.botUserId) {
                    console.log(`[Slack] ⏭ Skipping app_mention from bot user or no user: ${user}`);
                    break;
                }

                // Strip the mention tag (e.g. <@U0AHVQFG90C>)
                const text = rawText.replace(/<@[A-Z0-9]+>/g, "").trim();

                console.log(`[Slack] 🤖 Mention from ${user} in ${channel}: ${text}`);

                // Enqueue to SLACK_QUEUE for agent processing
                await this.enqueueMessage({
                    envelopeId,
                    eventType: "app_mention",
                    userId: user,
                    channelId: channel,
                    channelType: "channel",
                    text,
                    ts,
                    threadTs,
                    teamId,
                    enqueuedAt: new Date().toISOString(),
                    raw: innerEvent,
                });
                break;
            }

            // ── Member joined / left ───────────────────────────────────────────
            case "member_joined_channel":
                console.log(`[Slack] 👤 User ${innerEvent.user} joined ${innerEvent.channel}`);
                break;

            case "member_left_channel":
                console.log(`[Slack] 👤 User ${innerEvent.user} left ${innerEvent.channel}`);
                break;

            // ── Channel created ────────────────────────────────────────────────
            case "channel_created": {
                const ch = innerEvent.channel;
                console.log(`[Slack] 📢 Channel created: ${ch?.name} (${ch?.id})`);
                break;
            }

            // ── App Home opened ────────────────────────────────────────────────
            case "app_home_opened":
                console.log(`[Slack] 🏠 App Home opened by ${innerEvent.user}`);
                break;

            default:
                console.log(`[Slack] ℹ️  Unhandled inner event type: ${innerType}`);
        }
    }

    /**
     * Enqueue a SlackQueueMessage to Kafka topic for agent processing.
     * Logs a warning if Kafka is not yet attached.
     * Messages are automatically filtered by KafkaService to exclude bot/LLM messages.
     */
    private async enqueueMessage(msg: SlackQueueMessage): Promise<void> {
        if (!msg.text.trim()) {
            console.log(`[Slack] ⏭ Skipping empty message from ${msg.userId}`);
            return;
        }
        if (!this.kafka) {
            console.warn("[Slack] ⚠ Kafka not attached — message not enqueued. Call setKafka() after connectProducer().");
            return;
        }
        try {
            // Send to Kafka topic - filtering happens inside KafkaService.sendMessage()
            await this.kafka.sendMessage(CHANNELS.SLACK_QUEUE, msg);
            console.log(`[Slack] ✔ Sent [${msg.eventType}] from ${msg.userId} in ${msg.channelId} → Kafka topic: ${CHANNELS.SLACK_QUEUE}`);
        } catch (err) {
            console.error("[Slack] ✘ Failed to send message to Kafka:", err);
        }
    }

    /** Gracefully stop the WebSocket */
    async stop() {
        this.stopping = true;
        if (this.reconnectTimer) {
            clearTimeout(this.reconnectTimer);
            this.reconnectTimer = undefined;
        }
        this.ws?.close();
        console.log("[Slack] 🛑 Socket stopped");
    }

    // ─── Slack HTTP API ────────────────────────────────────────────────────────

    /** Send a message to a channel */
    async sendMessage(channel: string, text: string, threadTs?: string): Promise<string> {
        try {
            const res = await this.http.post("/chat.postMessage", {
                channel,
                text,
                ...(threadTs ? { thread_ts: threadTs } : {}),
            });
            if (!res.data.ok) return `Slack error: ${res.data.error}`;
            return JSON.stringify(res.data);
        } catch (err: any) {
            return `Error sending message: ${err?.message ?? err}`;
        }
    }

    /** Fetch recent messages from a channel */
    async getChannelHistory(channel: string, limit = 20): Promise<string> {
        try {
            const res = await this.http.get("/conversations.history", {
                params: { channel, limit },
            });
            if (!res.data.ok) return `Slack error: ${res.data.error}`;
            return JSON.stringify(res.data);
        } catch (err: any) {
            return `Error fetching channel history: ${err?.message ?? err}`;
        }
    }

    /** List all channels the bot has access to (single page, optional cursor for pagination) */
    async listChannels(limit = 200, cursor?: string): Promise<string> {
        try {
            const res = await this.http.get("/conversations.list", {
                params: {
                    types: "public_channel,private_channel",
                    limit,
                    ...(cursor ? { cursor } : {}),
                },
            });
            if (!res.data.ok) return JSON.stringify({ ok: false, error: res.data.error });
            return JSON.stringify(res.data);
        } catch (err: any) {
            return JSON.stringify({ ok: false, error: err?.message ?? String(err) });
        }
    }

    /** Create a new Slack channel */
    async createChannel(name: string, is_private = false): Promise<string> {
        try {
            const res = await this.http.post("/conversations.create", { name, is_private });
            if (!res.data.ok) return `Slack error: ${res.data.error}`;
            return JSON.stringify(res.data);
        } catch (err: any) {
            return `Error creating channel: ${err?.message ?? err}`;
        }
    }

    /** Invite users to a channel */
    async addMembersToChannel(channel: string, users: string[]): Promise<string> {
        try {
            const res = await this.http.post("/conversations.invite", { channel, users });
            if (!res.data.ok) return `Slack error: ${res.data.error}`;
            return JSON.stringify(res.data);
        } catch (err: any) {
            return `Error adding members to channel: ${err?.message ?? err}`;
        }
    }

    /**
     * Fetch all members in a specific Slack channel.
     * Uses conversations.members with cursor-based pagination.
     * Returns the raw JSON string from the Slack API.
     */
    async getChannelMembers(channel: string, limit = 200): Promise<string> {
        try {
            const allMembers: string[] = [];
            let cursor: string | undefined;

            do {
                const res = await this.http.get("/conversations.members", {
                    params: {
                        channel,
                        limit,
                        ...(cursor ? { cursor } : {}),
                    },
                });

                if (!res.data.ok) {
                    return JSON.stringify({ ok: false, error: res.data.error });
                }

                allMembers.push(...(res.data.members ?? []));
                cursor = res.data.response_metadata?.next_cursor;
            } while (cursor);

            return JSON.stringify({ ok: true, members: allMembers });
        } catch (err: any) {
            return JSON.stringify({ ok: false, error: err?.message ?? String(err) });
        }
    }

    /**
     * Fetch all members in the Slack workspace.
     * Uses users.list with cursor-based pagination to retrieve every member.
     * Returns the raw JSON string from the Slack API.
     */
    async getWorkspaceMembers(limit = 200): Promise<string> {
        try {
            const allMembers: any[] = [];
            let cursor: string | undefined;

            do {
                const res = await this.http.get("/users.list", {
                    params: {
                        limit,
                        ...(cursor ? { cursor } : {}),
                    },
                });

                if (!res.data.ok) {
                    return JSON.stringify({ ok: false, error: res.data.error });
                }

                allMembers.push(...(res.data.members ?? []));
                cursor = res.data.response_metadata?.next_cursor;
            } while (cursor);

            return JSON.stringify({ ok: true, members: allMembers });
        } catch (err: any) {
            return JSON.stringify({ ok: false, error: err?.message ?? String(err) });
        }
    }
}

// 
