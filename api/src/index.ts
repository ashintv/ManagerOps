import "dotenv/config";
import app from "./server.js";
import { RedisService } from "./services/redis/redis.service.js";
import { KafkaService } from "./services/kafka/kafka.service.js";
import { AgentService } from "./services/agent/agent.service.js";
import { GitHubService } from "./services/github/github.service.js";
import { SlackRawSocket } from "./services/slack/slack.events.new.js";
import { connectDB } from "./db/mongo.js";

export const redis_service = new RedisService();
export const kafka_service = new KafkaService();
export const slack_service = new SlackRawSocket();
export const git_service = new GitHubService();
export const agent_service = new AgentService(redis_service, git_service);

app.listen(3000, async () => {
    console.log("=".repeat(60));
    console.log("🚀 M-ops Server Starting...");
    console.log("=".repeat(60));

    try {
        // Connect to MongoDB
        console.log("[MongoDB] Connecting...");
        await connectDB();
        console.log("[MongoDB] ✅ Connected");

        // Connect to Redis
        console.log("[Redis] Connecting...");
        await redis_service.connect();
        console.log("[Redis] ✅ Connected");

        // Connect Kafka producer for sending messages
        console.log("[Kafka] Connecting producer...");
        await kafka_service.connectProducer();
        console.log("[Kafka] ✅ Producer connected");

        // Set bot user ID for message filtering
        const botUserId = process.env.SLACK_BOT_USER_ID;
        if (botUserId) {
            kafka_service.setBotUserId(botUserId);
            console.log(`[Kafka] ✅ Bot user ID configured: ${botUserId}`);
        } else {
            console.warn("[Kafka] ⚠️ SLACK_BOT_USER_ID not set - bot message filtering may not work correctly");
        }

        // Attach Kafka to Slack service so incoming events can be sent to Kafka topic
        console.log("[Slack] Attaching Kafka service...");
        slack_service.setKafka(kafka_service);
        console.log("[Slack] ✅ Kafka attached");

        // Attach Kafka to Agent service so it can consume messages
        console.log("[Agent] Attaching Kafka service...");
        agent_service.setKafka(kafka_service);
        console.log("[Agent] ✅ Kafka attached");

        // Start agent runtime loop FIRST — consumes from Kafka topic and invokes agent per channel
        // This ensures the consumer is ready before Slack starts sending messages
        console.log("[Agent] Starting runtime loop...");
        agent_service.startRuntime().catch((err) => {
            console.error("[AgentService] ❌ Runtime loop crashed:", err);
            console.error("[AgentService] 📋 Stack trace:", err.stack);
            process.exit(1); // Exit on critical failure
        });

        // Wait a moment to ensure Kafka consumer is fully subscribed
        await new Promise(resolve => setTimeout(resolve, 2000));
        console.log("[Agent] ✅ Runtime loop started and ready");

        // Start Slack Socket Mode listener LAST — sends all incoming events to Kafka topic
        // This prevents messages from being queued before the agent is ready to process them
        console.log("[Slack] Starting Socket Mode listener...");
        await slack_service.start();
        console.log("[Slack] ✅ Socket Mode listener started");

        console.log("=".repeat(60));
        console.log("✅ Server running on port 3000");
        console.log("✅ All services initialized successfully");
        console.log("=".repeat(60));
    } catch (err) {
        console.error("=".repeat(60));
        console.error("❌ Server initialization failed:", err);
        console.error("=".repeat(60));
        process.exit(1);
    }
});


