import "dotenv/config";
import { RedisService } from "./services/redis/redis.service.js";
import { KafkaService } from "./services/kafka/kafka.service.js";
import { SlackRawSocket } from "./services/slack/slack.events.new.js";
import { createLogger } from "./utils/logger.js";

const logger = createLogger("WSS-Service");

const redis_service = new RedisService();
const kafka_service = new KafkaService();
const slack_service = new SlackRawSocket();

async function startSlackWSS() {
    logger.separator();
    logger.info("🚀 Slack WebSocket Service Starting...");
    logger.separator();

    try {
        // Connect to Redis
        logger.info("Connecting to Redis...");
        await redis_service.connect();
        logger.info("✅ Redis connected successfully");

        // Connect Kafka producer for sending messages
        logger.info("Connecting to Kafka producer...");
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

        // Attach Kafka to Slack service so incoming events can be sent to Kafka topic
        logger.info("Attaching Kafka service to Slack...");
        slack_service.setKafka(kafka_service);
        logger.info("✅ Kafka attached to Slack service");

        // Start Slack Socket Mode listener
        logger.info("Starting Slack Socket Mode listener...");
        await slack_service.start();
        logger.info("✅ Slack Socket Mode listener started successfully");

        logger.separator();
        logger.info("✅ Slack WebSocket Service running");
        logger.info("✅ All services initialized successfully");
        logger.separator();
    } catch (err) {
        logger.separator();
        logger.error("❌ Slack WebSocket Service initialization failed", err);
        logger.separator();
        process.exit(1);
    }
}

// Start the service
startSlackWSS().catch((err) => {
    logger.error("❌ Fatal error in Slack WSS Service", err);
    process.exit(1);
});

// Graceful shutdown
process.on('SIGTERM', async () => {
    logger.info("SIGTERM signal received: shutting down gracefully");
    await redis_service.disconnect();
    await kafka_service.disconnect();
    process.exit(0);
});

process.on('SIGINT', async () => {
    logger.info("SIGINT signal received: shutting down gracefully");
    await redis_service.disconnect();
    await kafka_service.disconnect();
    process.exit(0);
});

// Made with Bob
