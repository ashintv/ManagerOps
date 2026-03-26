import "dotenv/config";
import { connectDB } from "./db/mongo.js";
import { createLogger } from "./utils/logger.js";
import { kafka_service } from "./config.js";
import express from "express";
import agentRoutes from "./routes/agent.route.js";
import projectRoutes from "./routes/project.route.js";
import slackRoutes from "./routes/slack.route.js";
import githubRoutes from "./routes/github.route.js";
import userRoutes from "./routes/user.route.js";
import authRoutes from "./routes/auth.route.js";
import cors from "cors";
const app = express();

app.use(cors({ origin: "*" }));
app.use(express.json());
app.use("/api/auth", authRoutes);
app.use("/api/github", githubRoutes);
app.use("/api/agent", agentRoutes);
app.use("/api/project", projectRoutes);
app.use("/api/slack", slackRoutes);
app.use("/api/user", userRoutes);

export default app;
const logger = createLogger("API-Service");

const PORT = process.env.API_PORT || 3000;

app.listen(PORT, async () => {
    logger.separator();
    logger.info(`🚀 Express API Service Starting on port ${PORT}...`);
    logger.separator();

    try {
        // Connect to MongoDB
        logger.info("Connecting to MongoDB...");
        await connectDB();
        logger.info("✅ MongoDB connected successfully");

        // Connect Kafka producer for sending messages
        logger.info("Connecting to Kafka producer...");
        await kafka_service.connectProducer();
        logger.info("✅ Kafka producer connected successfully");

        logger.separator();
        logger.info(`✅ Express API Service running on port ${PORT}`);
        logger.info("✅ All services initialized successfully");
        logger.separator();
    } catch (err) {
        logger.separator();
        logger.error("❌ Express API Service initialization failed", err);
        logger.separator();
        process.exit(1);
    }
});

// Graceful shutdown
process.on('SIGTERM', async () => {
    logger.info("SIGTERM signal received: closing HTTP server");
    await kafka_service.disconnect();
    process.exit(0);
});

process.on('SIGINT', async () => {
    logger.info("SIGINT signal received: closing HTTP server");
    await kafka_service.disconnect();
    process.exit(0);
});

// Made with Bob
