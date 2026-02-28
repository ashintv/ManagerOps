// import WebSocket from "ws";
// import axios from "axios";
// import type { RedisService } from "../redis/redis.service.js";
// import { CHANNELS } from "../../config/channels.config.js";

// export class SlackRawSocket {
//     private ws: WebSocket | null = null;
//     private appToken: string;
//     private reconnectTimeout?: NodeJS.Timeout;
//     private redis: RedisService;
//     constructor(redis: RedisService) {
//         if (!process.env.SLACK_APP_TOKEN) {
//             throw new Error("SLACK_APP_TOKEN not set");
//         }
//         this.redis = redis
//         this.appToken = process.env.SLACK_APP_TOKEN;
//     }

//     /* ------------------------------------------------ */
//     /* 1️⃣ Get WebSocket URL via apps.connections.open */
//     /* ------------------------------------------------ */
//     private async getWebSocketUrl(): Promise<string> {
//         const response = await axios.post(
//             "https://slack.com/api/apps.connections.open",
//             new URLSearchParams(),
//             {
//                 headers: {
//                     Authorization: `Bearer ${this.appToken}`,
//                     "Content-Type": "application/x-www-form-urlencoded",
//                 },
//             }
//         );

//         if (!response.data.ok) {
//             throw new Error(
//                 `Failed to open connection: ${JSON.stringify(response.data)}`
//             );
//         }

//         return response.data.url;
//     }

//     /* ------------------------------------------------ */
//     /* 2️⃣ Connect to WebSocket */
//     /* ------------------------------------------------ */
//     async start() {
//         const url = await this.getWebSocketUrl();

//         console.log("[Slack] Connecting to:", url);

//         this.ws = new WebSocket(url);

//         this.ws.on("open", () => {
//             console.log("[Slack] ✅ WebSocket connected");
//         });

//         this.ws.on("message", async (data) => {

//             const message = JSON.parse(data.toString());

//             await this.handleMessage(message);

//         });

//         this.ws.on("close", () => {
//             console.warn("[Slack] ❌ WebSocket closed");
//             this.scheduleReconnect();
//         });

//         this.ws.on("error", (err) => {
//             console.error("[Slack] WebSocket error:", err);
//         });
//     }

//     /* ------------------------------------------------ */
//     /* 3️⃣ Handle Incoming Slack Messages */
//     /* ------------------------------------------------ */
//     private async handleMessage(message: any) {
//         // ACK immediately to prevent Slack retries
//         console.log("[Slack] 💬 Handling message:", message);
        

//         const payload = message?.payload;
//         if (!payload) {
//             console.log("[Slack] ⚠ No payload in message, skipping");
//             return;
//         }

//         const event = payload?.event;
//         if (!event) {
//             console.log("[Slack] ⚠ No event in payload, type:", payload?.type);
//             return;
//         }

//         console.log(`[Slack] ✉ Event [${event.type}]:`, JSON.stringify(event, null, 2));

//         await this.redis.publish(CHANNELS.SLACK_EVENTS, event);

//         this.ack(message.envelope_id);
//         console.log(`[Slack] ✔ Published event [${event.type}] → ${CHANNELS.SLACK_EVENTS}`);
//     }

//     /* ------------------------------------------------ */
//     /* 4️⃣ ACK Required Events */
//     /* ------------------------------------------------ */
//     private async ack(envelopeId: string) {
//         if (!this.ws) return;

//         this.ws.send(
//             JSON.stringify({
//                 envelope_id: envelopeId,
//             })
//         );

//         console.log("[Slack] ✔ ACK sent:", envelopeId);
//     }


//     /* ------------------------------------------------ */
//     /* 6️⃣ Reconnect Logic */
//     /* ------------------------------------------------ */
//     private scheduleReconnect() {
//         if (this.reconnectTimeout) return;

//         console.log("[Slack] 🔄 Reconnecting in 3 seconds...");

//         this.reconnectTimeout = setTimeout(async () => {
//             this.reconnectTimeout = undefined;
//             await this.start();
//         }, 3000);
//     }

//     /* ------------------------------------------------ */
//     /* 7️⃣ Graceful Shutdown */
//     /* ------------------------------------------------ */
//     async stop() {
//         this.ws?.close();
//         console.log("[Slack] 🛑 Socket stopped");
//     }
// }