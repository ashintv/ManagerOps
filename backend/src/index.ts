import "dotenv/config";
import { connectDB } from "./db/mongo.js";
import { redis_service, kafka_service, agent_service, slack_service } from "./services.js";
import { createLogger } from "./utils/logger.js";
import mongoose from "mongoose";
import express from "express";
import agentRoutes from "./routes/agent.route.js";
import projectRoutes from "./routes/project.route.js";
import slackRoutes from "./routes/slack.route.js";
import githubRoutes from "./routes/github.route.js";
import userRoutes from "./routes/user.route.js";
import authRoutes from "./routes/auth.route.js";
import cors from "cors";

const logger = createLogger("Main-Service");

// Initialize Express app
const app = express();
app.use(cors({ origin: "*" }));
app.use(express.json());
app.use("/api/auth", authRoutes);
app.use("/api/github", githubRoutes);
app.use("/api/agent", agentRoutes);
app.use("/api/project", projectRoutes);
app.use("/api/slack", slackRoutes);
app.use("/api/user", userRoutes);

const PORT = process.env.API_PORT || 3000;

async function startAllServices() {
    logger.separator();
    logger.info("🚀 Starting All Services...");
    logger.separator();

    try {
        // 1. Connect to MongoDB
        logger.info("📦 Connecting to MongoDB...");
        await connectDB();
        logger.info("✅ MongoDB connected successfully");

        // 2. Connect to Redis
        logger.info("🔴 Connecting to Redis...");
        await redis_service.connect();
        logger.info("✅ Redis connected successfully");

        // 3. Connect Kafka (both producer and consumer)
        logger.info("📨 Connecting to Kafka...");
        await kafka_service.connectProducer();
        logger.info("✅ Kafka producer connected successfully");

        // Set bot user ID for message filtering
        const botUserId = process.env.SLACK_BOT_USER_ID;
        if (botUserId) {
            kafka_service.setBotUserId(botUserId);
            logger.info(`✅ Bot user ID configured: ${botUserId}`);
        } else {
            logger.warn("⚠️ SLACK_BOT_USER_ID not set - bot message filtering may not work correctly");
        }

        // 4. Start Slack WebSocket Service
        logger.info("💬 Starting Slack WebSocket Service...");
        slack_service.setKafka(kafka_service);
        await slack_service.start();
        logger.info("✅ Slack WebSocket Service started successfully");

        // 5. Start Agent Service Runtime
        logger.info("🤖 Starting Agent Service Runtime...");
        agent_service.setKafka(kafka_service);
        agent_service.startRuntime().catch((err) => {
            logger.error("❌ Agent runtime loop crashed", err);
            process.exit(1);
        });
        
        // Wait for Kafka consumer to be fully subscribed
        await new Promise(resolve => setTimeout(resolve, 2000));
        logger.info("✅ Agent Service Runtime started successfully");

        // 6. Start Express API Server
        logger.info("🌐 Starting Express API Server...");
        await new Promise<void>((resolve) => {
            app.listen(PORT, () => {
                logger.info(`✅ Express API Server running on port ${PORT}`);
                resolve();
            });
        });

        logger.separator();
        logger.info("✅ ALL SERVICES RUNNING SUCCESSFULLY");
        logger.info(`   📦 MongoDB: Connected`);
        logger.info(`   🔴 Redis: Connected`);
        logger.info(`   📨 Kafka: Producer & Consumer Connected`);
        logger.info(`   💬 Slack WebSocket: Listening`);
        logger.info(`   🤖 Agent Runtime: Processing Messages`);
        logger.info(`   🌐 API Server: http://localhost:${PORT}`);
        logger.separator();

    } catch (err) {
        logger.separator();
        logger.error("❌ Service initialization failed", err);
        logger.separator();
        process.exit(1);
    }
}

// Start all services
startAllServices().catch((err) => {
    logger.error("❌ Fatal error starting services", err);
    process.exit(1);
});

// Graceful shutdown
async function shutdown(signal: string) {
    logger.separator();
    logger.info(`${signal} signal received: shutting down gracefully...`);
    logger.separator();

    try {
        logger.info("Closing MongoDB connection...");
        await mongoose.disconnect();
        logger.info("✅ MongoDB disconnected");

        logger.info("Closing Redis connection...");
        await redis_service.disconnect();
        logger.info("✅ Redis disconnected");

        logger.info("Closing Kafka connection...");
        await kafka_service.disconnect();
        logger.info("✅ Kafka disconnected");

        logger.separator();
        logger.info("✅ All services shut down gracefully");
        logger.separator();
        process.exit(0);
    } catch (err) {
        logger.error("❌ Error during shutdown", err);
        process.exit(1);
    }
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

// Made with Bob