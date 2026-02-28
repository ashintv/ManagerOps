import WebSocket from "ws";
import axios from "axios";

export class SlackRawSocket {
    private ws: WebSocket | null = null;
    private appToken: string;
    private reconnectTimeout?: NodeJS.Timeout;

    constructor() {
        if (!process.env.SLACK_APP_TOKEN) {
            throw new Error("SLACK_APP_TOKEN not set");
        }

        this.appToken = process.env.SLACK_APP_TOKEN;
    }

    /* ------------------------------------------------ */
    /* 1️⃣ Get WebSocket URL via apps.connections.open */
    /* ------------------------------------------------ */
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
            throw new Error(
                `Failed to open connection: ${JSON.stringify(response.data)}`
            );
        }

        return response.data.url;
    }

    /* ------------------------------------------------ */
    /* 2️⃣ Connect to WebSocket */
    /* ------------------------------------------------ */
    async start() {
        const url = await this.getWebSocketUrl();

        console.log("[Slack] Connecting to:", url);

        this.ws = new WebSocket(url);

        this.ws.on("open", () => {
            console.log("[Slack] ✅ WebSocket connected");
        });

        this.ws.on("message", async (data) => {

            const message = JSON.parse(data.toString());

            await this.handleMessage(message);

        });

        this.ws.on("close", () => {
            console.warn("[Slack] ❌ WebSocket closed");
            this.scheduleReconnect();
        });

        this.ws.on("error", (err) => {
            console.error("[Slack] WebSocket error:", err);
        });
    }

    /* ------------------------------------------------ */
    /* 3️⃣ Handle Incoming Slack Messages */
    /* ------------------------------------------------ */
    private async handleMessage(message: any) {

        
        const { type, envelope_id, payload } = message;
        
        switch (type) {
            case "hello":
                console.log("[Slack] 👋 Hello received");
                break;

            case "disconnect":
                console.warn("[Slack] ⚠ Disconnect:", message.reason);
                this.ws?.close();
                break;

            case "events_api":
            case "interactive":
            case "slash_commands":
                await this.processEvent(payload);
                await this.ack(envelope_id);
                break;

            default:
                console.log("[Slack] Unknown type:", type);
        }
    }

    /* ------------------------------------------------ */
    /* 4️⃣ ACK Required Events */
    /* ------------------------------------------------ */
    private async ack(envelopeId: string) {
        if (!this.ws) return;

        this.ws.send(
            JSON.stringify({
                envelope_id: envelopeId,
            })
        );

        console.log("[Slack] ✔ ACK sent:", envelopeId);
    }

    /* ------------------------------------------------ */
    /* 5️⃣ Process Slack Payload */
    /* ------------------------------------------------ */
    private async processEvent(payload: any) {
        console.log("[Slack] 🔥 Processing event:", payload.type);

        // Example: publish to Redis here
        // await redis.publish("SLACK_EVENTS", payload);
    }

    /* ------------------------------------------------ */
    /* 6️⃣ Reconnect Logic */
    /* ------------------------------------------------ */
    private scheduleReconnect() {
        if (this.reconnectTimeout) return;

        console.log("[Slack] 🔄 Reconnecting in 3 seconds...");

        this.reconnectTimeout = setTimeout(async () => {
            this.reconnectTimeout = undefined;
            await this.start();
        }, 3000);
    }

    /* ------------------------------------------------ */
    /* 7️⃣ Graceful Shutdown */
    /* ------------------------------------------------ */
    async stop() {
        this.ws?.close();
        console.log("[Slack] 🛑 Socket stopped");
    }
}