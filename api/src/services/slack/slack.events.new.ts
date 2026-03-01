import WebSocket from "ws";
import axios, { type AxiosInstance } from "axios";
import dotenv from "dotenv";
import type { RedisService } from "../redis/redis.service.js";
import { CHANNELS } from "../../config/channels.config.js";
import type { SlackQueueMessage } from "../../types.js";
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
 *  - Auto-replies to DMs and channel @mentions
 */
export class SlackRawSocket {
    private ws: WebSocket | null = null;
    private appToken: string;
    private http: AxiosInstance;
    private redis: RedisService;

    // Reconnect state
    private reconnectDelay = 1_000;   // starts at 1s, doubles each attempt
    private readonly maxReconnectDelay = 30_000;
    private reconnectTimer?: NodeJS.Timeout;
    private stopping = false;

    // Deduplication: rolling window of last 500 envelope IDs
    private seenEnvelopes = new Set<string>();
    private seenQueue: string[] = [];
    private readonly MAX_SEEN = 500;

    constructor(redis: RedisService) {
        if (!process.env.SLACK_APP_TOKEN) throw new Error("SLACK_APP_TOKEN not set");
        if (!process.env.SLACK_BOT_TOKEN) throw new Error("SLACK_BOT_TOKEN not set");

        this.appToken = process.env.SLACK_APP_TOKEN;
        this.redis = redis;

        this.http = axios.create({
            baseURL: "https://slack.com/api/",
            headers: {
                Authorization: `Bearer ${process.env.SLACK_BOT_TOKEN}`,
                "Content-Type": "application/json",
            },
        });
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
        const { type, envelope_id, payload } = frame;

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
                this.processEvent(envelope_id, payload).catch((err) =>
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
    private async processEvent(envelopeId: string, payload: any) {
        const eventType = payload?.type ?? "unknown";
        const innerEvent: Record<string, any> = payload?.event ?? payload;
        const innerType: string = innerEvent?.type ?? eventType;

        console.log(`[Slack] 🔥 Event type: ${eventType} | inner: ${innerType}`);
        console.log(`[Slack] 📦 Payload:`, JSON.stringify(innerEvent, null, 2));

        switch (innerType) {
            // ── Message (DM, group, channel) ───────────────────────────────────
            case "message": {
                // Skip system subtypes (channel_join, message_changed, etc.) and bot messages
                if (innerEvent.subtype || innerEvent.bot_id) break;

                const user: string = innerEvent.user ?? "";
                const text: string = innerEvent.text ?? "";
                const channel: string = innerEvent.channel ?? "";
                const channelType: string = innerEvent.channel_type ?? "";
                const threadTs: string | undefined = innerEvent.thread_ts;
                const ts: string = innerEvent.ts ?? "";
                const teamId: string = payload?.team_id ?? innerEvent.team ?? "";

                // Enqueue with full metadata
                const msgJob: SlackQueueMessage = {
                    envelopeId,
                    eventType: innerType,
                    userId: user,
                    channelId: channel,
                    channelType,
                    text,
                    ts,
                    threadTs,
                    teamId,
                    enqueuedAt: new Date().toISOString(),
                    raw: innerEvent,
                };
                await this.redis.enqueue(CHANNELS.SLACK_QUEUE, msgJob);
                console.log(`[Slack] 📥 Enqueued message from ${user} in ${channel} [${channelType}]`);

                if (channelType === "im") {
                    // ── Direct Message ─────────────────────────────────────────
                    console.log(`[Slack] 💬 DM from ${user}: ${text}`);
                    await this.replyToMessage(channel, text, user, threadTs);
                } else {
                    // ── Group / Channel message (log only; reply on @mention) ──
                    console.log(`[Slack] 💬 Message from ${user} in ${channel} [${channelType}]: ${text}`);
                }
                break;
            }

            // ── Bot @mentioned in a channel ────────────────────────────────────
            case "app_mention": {
                const user: string = innerEvent.user ?? "";
                const rawText: string = innerEvent.text ?? "";
                const channel: string = innerEvent.channel ?? "";
                const threadTs: string | undefined = innerEvent.thread_ts;
                const ts: string = innerEvent.ts ?? "";
                const teamId: string = payload?.team_id ?? innerEvent.team ?? "";

                // Strip the mention tag (e.g. <@U0AHVQFG90C>)
                const text = rawText.replace(/<@[A-Z0-9]+>/g, "").trim();

                // Enqueue with full metadata
                const mentionJob: SlackQueueMessage = {
                    envelopeId,
                    eventType: innerType,
                    userId: user,
                    channelId: channel,
                    channelType: "channel",
                    text,
                    ts,
                    threadTs,
                    teamId,
                    enqueuedAt: new Date().toISOString(),
                    raw: innerEvent,
                };
                await this.redis.enqueue(CHANNELS.SLACK_QUEUE, mentionJob);
                console.log(`[Slack] 📥 Enqueued mention from ${user} in ${channel}`);

                console.log(`[Slack] 🤖 Mention from ${user} in ${channel}: ${text}`);
                await this.replyToMessage(channel, text, user, threadTs);
                break;
            }

            // ── Member joined / left ───────────────────────────────────────────
            case "member_joined_channel": {
                const joinJob: SlackQueueMessage = {
                    envelopeId,
                    eventType: innerType,
                    userId: innerEvent.user ?? "",
                    channelId: innerEvent.channel ?? "",
                    channelType: innerEvent.channel_type ?? "channel",
                    text: "",
                    ts: innerEvent.event_ts ?? new Date().toISOString(),
                    teamId: payload?.team_id ?? innerEvent.team ?? "",
                    enqueuedAt: new Date().toISOString(),
                    raw: innerEvent,
                };
                await this.redis.enqueue(CHANNELS.SLACK_QUEUE, joinJob);
                console.log(`[Slack] 👤 User ${innerEvent.user} joined ${innerEvent.channel}`);
                break;
            }

            case "member_left_channel": {
                const leaveJob: SlackQueueMessage = {
                    envelopeId,
                    eventType: innerType,
                    userId: innerEvent.user ?? "",
                    channelId: innerEvent.channel ?? "",
                    channelType: innerEvent.channel_type ?? "channel",
                    text: "",
                    ts: innerEvent.event_ts ?? new Date().toISOString(),
                    teamId: payload?.team_id ?? innerEvent.team ?? "",
                    enqueuedAt: new Date().toISOString(),
                    raw: innerEvent,
                };
                await this.redis.enqueue(CHANNELS.SLACK_QUEUE, leaveJob);
                console.log(`[Slack] 👤 User ${innerEvent.user} left ${innerEvent.channel}`);
                break;
            }

            // ── Channel created ────────────────────────────────────────────────
            case "channel_created": {
                const ch = innerEvent.channel;
                const channelCreatedJob: SlackQueueMessage = {
                    envelopeId,
                    eventType: innerType,
                    userId: ch?.creator ?? "",
                    channelId: ch?.id ?? "",
                    channelType: "channel",
                    text: `Channel created: ${ch?.name}`,
                    ts: String(ch?.created ?? Date.now()),
                    teamId: payload?.team_id ?? "",
                    enqueuedAt: new Date().toISOString(),
                    raw: innerEvent,
                };
                await this.redis.enqueue(CHANNELS.SLACK_QUEUE, channelCreatedJob);
                console.log(`[Slack] 📢 Channel created: ${ch?.name} (${ch?.id})`);
                break;
            }

            // ── App Home opened ────────────────────────────────────────────────
            case "app_home_opened": {
                const homeJob: SlackQueueMessage = {
                    envelopeId,
                    eventType: innerType,
                    userId: innerEvent.user ?? "",
                    channelId: innerEvent.channel ?? "",
                    channelType: "im",
                    text: "",
                    ts: innerEvent.event_ts ?? new Date().toISOString(),
                    teamId: payload?.team_id ?? "",
                    enqueuedAt: new Date().toISOString(),
                    raw: innerEvent,
                };
                await this.redis.enqueue(CHANNELS.SLACK_QUEUE, homeJob);
                console.log(`[Slack] 🏠 App Home opened by ${innerEvent.user}`);
                break;
            }

            default:
                console.log(`[Slack] ℹ️  Unhandled inner event type: ${innerType}`);
        }
    }

    /**
     * Reply to a message.
     * - DMs: echoes the user's message back.
     * - Channel @mentions: acknowledges and echoes the request.
     * Replies in-thread when a thread_ts is present.
     */
    private async replyToMessage(
        channel: string,
        userText: string,
        userId: string,
        threadTs?: string
    ) {
        const replyText = userText
            ? `<@${userId}> You said: *${userText}*`
            : `<@${userId}> 👋 Hey! I'm your M-ops bot. Mention me with a command to get started.`;

        try {
            const res = await this.http.post("/chat.postMessage", {
                channel,
                text: replyText,
                ...(threadTs ? { thread_ts: threadTs } : {}),
            });

            if (!res.data.ok) {
                console.error(`[Slack] ✘ chat.postMessage error: ${res.data.error}`);
            } else {
                console.log(`[Slack] ✉ Replied to ${userId} in ${channel}`);
            }
        } catch (err: any) {
            console.error(`[Slack] ✘ Failed to reply:`, err?.response?.data ?? err?.message ?? err);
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

    /** List all channels the bot has access to */
    async listChannels(): Promise<string> {
        try {
            const res = await this.http.get("/conversations.list", {
                params: { types: "public_channel,private_channel", limit: 100 },
            });
            if (!res.data.ok) return `Slack error: ${res.data.error}`;
            return JSON.stringify(res.data);
        } catch (err: any) {
            return `Error listing channels: ${err?.message ?? err}`;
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
    async listMembersInChannel(channel: string): Promise<string> {
        try {
            const res = await this.http.get("/conversations.members", {
                params: { channel },
            });
            if (!res.data.ok) return `Slack error: ${res.data.error}`;
            return JSON.stringify(res.data);
        } catch (err: any) {
            return `Error listing members in channel: ${err?.message ?? err}`;
        }
    }

    async listMembersInWorkspace(): Promise<string> {
        try {
            const res = await this.http.get("/users.list");
            if (!res.data.ok) return `Slack error: ${res.data.error}`;
            return JSON.stringify(res.data);
        } catch (err: any) {
            return `Error listing members in workspace: ${err?.message ?? err}`;
        }
    }



    getSlackTools(channel: string) {
        return [
            {
                name: "list_members_in_channel",
                description: "List all members in a Slack channel",
                input_schema: {
                    type: "object",
                    properties: {},
                    required: [],
                },
                handler: () => this.listMembersInChannel(channel),
            },
            {
                name: "add_members_to_channel",
                description: "Add members to a Slack channel",
                input_schema: {
                    type: "object",
                    properties: {
                        users: {
                            type: "array",
                            items: { type: "string" },
                            description: "List of user IDs to add to the channel",
                        },
                    },
                    required: ["users"],
                },
                handler: ({ users }: { users: string[] }) =>
                    this.addMembersToChannel(channel, users),
            },
            {
                name: "read_channel_history",
                description: "Read message history from a Slack channel with cursor-based pagination",
                input_schema: {
                    type: "object",
                    properties: {
                        limit: {
                            type: "number",
                            description: "Number of messages to fetch (default 20)",
                        },
                        cursor: {
                            type: "string",
                            description: "Pagination cursor for next page of results",
                        },
                    },
                    required: [],
                },
                handler: async ({ limit = 20, cursor }: { limit?: number; cursor?: string }) => {
                    try {
                        const res = await this.http.get("/conversations.history", {
                            params: { channel, limit, ...(cursor ? { cursor } : {}) },
                        });
                        if (!res.data.ok) return `Slack error: ${res.data.error}`;
                        return JSON.stringify(res.data);
                    } catch (err: any) {
                        return `Error fetching channel history: ${err?.message ?? err}`;
                    }
                },
            },
            {
                name: "search_messages",
                description: "Search messages in Slack",
                input_schema: {
                    type: "object",
                    properties: {
                        query: {
                            type: "string",
                            description: "Search query string",
                        },
                        cursor: {
                            type: "string",
                            description: "Pagination cursor for next page of results",
                        },
                        limit: {
                            type: "number",
                            description: "Number of results to return (default 20)",
                        },
                    },
                    required: ["query"],
                },
                handler: async ({
                    query,
                    cursor,
                    limit = 20,
                }: {
                    query: string;
                    cursor?: string;
                    limit?: number;
                }) => {
                    try {
                        const res = await this.http.get("/search.messages", {
                            params: {
                                query: `in:#${channel} ${query}`,
                                count: limit,
                                ...(cursor ? { cursor } : {}),
                            },
                        });
                        if (!res.data.ok) return `Slack error: ${res.data.error}`;
                        return JSON.stringify(res.data);
                    } catch (err: any) {
                        return `Error searching messages: ${err?.message ?? err}`;
                    }
                },
            },
            {
                name: "send_message",
                description: "Send a message to the Slack channel",
                input_schema: {
                    type: "object",
                    properties: {
                        text: {
                            type: "string",
                            description: "Message text to send",
                        },
                        thread_ts: {
                            type: "string",
                            description: "Thread timestamp to reply in a thread",
                        },
                    },
                    required: ["text"],
                },
                handler: ({ text, thread_ts }: { text: string; thread_ts?: string }) =>
                    this.sendMessage(channel, text, thread_ts),
            },
        ];

    }
}

// Made with Bob
