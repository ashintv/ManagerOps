import "dotenv/config";
import { RedisService } from "./services/redis/redis.service.js";
import { KafkaService } from "./services/kafka/kafka.service.js";
import { AgentService } from "./services/agent/agent.service.js";
import { GitHubService } from "./services/github/github.service.js";
import { createLogger } from "./utils/logger.js";
import { connectDB } from "./db/mongo.js";
import mongoose from "mongoose";

const logger = createLogger("Agent-Service");

const redis_service = new RedisService();
const kafka_service = new KafkaService();
const git_service = new GitHubService();
const agent_service = new AgentService(redis_service, git_service);

async function startAgentService() {
    logger.separator();
    logger.info("🚀 Agent Service Starting...");
    logger.separator();

    try {
        // Connect to MongoDB
        logger.info("Connecting to MongoDB...");
        await connectDB();
        logger.info("✅ MongoDB connected successfully");

        // Connect to Redis
        logger.info("Connecting to Redis...");
        await redis_service.connect();
        logger.info("✅ Redis connected successfully");

        // Connect Kafka consumer for receiving messages
        logger.info("Connecting to Kafka...");
        await kafka_service.connectProducer();
        logger.info("✅ Kafka connected successfully");

        // Set bot user ID for message filtering
        const botUserId = process.env.SLACK_BOT_USER_ID;
        if (botUserId) {
            kafka_service.setBotUserId(botUserId);
            logger.info(`✅ Bot user ID configured: ${botUserId}`);
        } else {
            logger.warn("⚠️ SLACK_BOT_USER_ID not set - bot message filtering may not work correctly");
        }

        // Attach Kafka to Agent service so it can consume messages
        logger.info("Attaching Kafka service to Agent...");
        agent_service.setKafka(kafka_service);
        logger.info("✅ Kafka attached to Agent service");

        // Start agent runtime loop - consumes from Kafka topic and invokes agent per channel
        logger.info("Starting Agent runtime loop...");
        agent_service.startRuntime().catch((err) => {
            logger.error("❌ Agent runtime loop crashed", err);
            process.exit(1);
        });

        // Wait a moment to ensure Kafka consumer is fully subscribed
        await new Promise(resolve => setTimeout(resolve, 2000));
        logger.info("✅ Agent runtime loop started and ready");

        logger.separator();
        logger.info("✅ Agent Service running");
        logger.info("✅ All services initialized successfully");
        logger.separator();
    } catch (err) {
        logger.separator();
        logger.error("❌ Agent Service initialization failed", err);
        logger.separator();
        process.exit(1);
    }
}

// Start the service
startAgentService().catch((err) => {
    logger.error("❌ Fatal error in Agent Service", err);
    process.exit(1);
});

// Graceful shutdown
process.on('SIGTERM', async () => {
    logger.info("SIGTERM signal received: shutting down gracefully");
    await mongoose.disconnect();
    await redis_service.disconnect();
    await kafka_service.disconnect();
    process.exit(0);
});

process.on('SIGINT', async () => {
    logger.info("SIGINT signal received: shutting down gracefully");
    await mongoose.disconnect();
    await redis_service.disconnect();
    await kafka_service.disconnect();
    process.exit(0);
});

// Made with Bob
