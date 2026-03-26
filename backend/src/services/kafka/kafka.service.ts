import { Kafka, type Producer, type Consumer, type EachMessagePayload } from "kafkajs";
import { createLogger } from "../../utils/logger.js";

const logger = createLogger("Kafka");

/**
 * KafkaService
 *
 * Provides Kafka-based message queue functionality:
 *  - Producer: Send messages to topics
 *  - Consumer: Subscribe to topics and process messages
 *  - Message filtering: Filter out bot messages and LLM responses
 *  - Replaces Redis queue (enqueue/dequeue) functionality
 */
export class KafkaService {
    private kafka: Kafka;
    private producer: Producer;
    private consumer: Consumer;
    private isProducerConnected = false;
    private isConsumerConnected = false;
    private botUserId: string | null = null;

    constructor(
        brokers: string[] = [process.env.KAFKA_BROKERS ?? "localhost:9092"],
        clientId: string = "mops-service"
    ) {
        this.kafka = new Kafka({
            clientId,
            brokers,
            retry: {
                initialRetryTime: 100,
                retries: 8,
            },
        });

        this.producer = this.kafka.producer();
        this.consumer = this.kafka.consumer({ groupId: `${clientId}-group` });
        
        // Get bot user ID from environment
        this.botUserId = process.env.SLACK_BOT_USER_ID ?? null;
    }

    /**
     * Set the bot user ID for message filtering
     * @param botUserId The Slack bot user ID (e.g., "U0AHVQFG90C")
     */
    setBotUserId(botUserId: string): void {
        this.botUserId = botUserId;
        logger.info(`Bot user ID set to: ${botUserId}`);
    }

    /**
     * Check if a message should be filtered out (bot or LLM message)
     * @param message The message object to check
     * @returns true if message should be filtered out, false otherwise
     */
    private shouldFilterMessage(message: any): boolean {
        // Filter out messages from the bot itself
        if (this.botUserId && message.userId === this.botUserId) {
            logger.debug(`🚫 Filtering bot message from ${message.userId}`);
            return true;
        }

        // Filter out messages with bot_id (bot messages)
        if (message.raw?.bot_id) {
            logger.debug(`🚫 Filtering bot message with bot_id: ${message.raw.bot_id}`);
            return true;
        }

        // Filter out messages with bot_profile (bot messages)
        if (message.raw?.bot_profile) {
            logger.debug(`🚫 Filtering bot message with bot_profile: ${message.raw.bot_profile?.id}`);
            return true;
        }

        // Filter out messages with subtype (system messages, bot messages, etc.)
        // BUT allow thread_broadcast subtype (user messages shared to channel)
        if (message.raw?.subtype && message.raw.subtype !== 'thread_broadcast') {
            logger.debug(`🚫 Filtering message with subtype: ${message.raw.subtype}`);
            return true;
        }

        // REMOVED: Overly aggressive LLM pattern filtering
        // These patterns can match legitimate user messages
        // Let the agent handle its own responses instead

        return false;
    }

    /**
     * Connect the producer. Must be called before sending messages.
     */
    async connectProducer(): Promise<void> {
        if (this.isProducerConnected) return;
        await this.producer.connect();
        this.isProducerConnected = true;
        console.log("[Kafka] Producer connected");
    }

    /**
     * Connect the consumer. Must be called before subscribing to topics.
     */
    async connectConsumer(): Promise<void> {
        if (this.isConsumerConnected) return;
        await this.consumer.connect();
        this.isConsumerConnected = true;
        console.log("[Kafka] Consumer connected");
    }

    /**
     * Send a message to a Kafka topic (equivalent to Redis enqueue).
     * Filters out bot messages and LLM responses before sending.
     * @param topic The Kafka topic name
     * @param message The message payload (will be JSON-serialized)
     * @param skipFilter Optional flag to bypass filtering (default: false)
     * @returns Promise that resolves when message is sent, or void if filtered
     */
    async sendMessage(topic: string, message: unknown, skipFilter = false): Promise<void> {
        if (!this.isProducerConnected) {
            throw new Error("[Kafka] Producer not connected. Call connectProducer() first.");
        }

        // Apply filtering unless explicitly skipped
        if (!skipFilter && this.shouldFilterMessage(message)) {
            console.log(`[Kafka] ⏭ Message filtered, not sent to topic: ${topic}`);
            return;
        }

        await this.producer.send({
            topic,
            messages: [
                {
                    value: JSON.stringify(message),
                    timestamp: Date.now().toString(),
                },
            ],
        });
        
        console.log(`[Kafka] ✔ Message sent to topic: ${topic}`);
    }

    /**
     * Subscribe to a Kafka topic and process messages (equivalent to Redis dequeue).
     * @param topic The Kafka topic name
     * @param handler Callback function to process each message
     */
    async subscribe(
        topic: string,
        handler: (message: unknown) => Promise<void>
    ): Promise<void> {
        if (!this.isConsumerConnected) {
            throw new Error("[Kafka] Consumer not connected. Call connectConsumer() first.");
        }

        // Subscribe from latest to avoid replaying old messages on restart
        await this.consumer.subscribe({ topic, fromBeginning: false });

        await this.consumer.run({
            eachMessage: async ({ topic, partition, message }: EachMessagePayload) => {
                const offset = message.offset;
                try {
                    const value = message.value?.toString();
                    if (!value) {
                        console.warn(`[Kafka] Empty message received from ${topic} at offset ${offset}`);
                        return;
                    }

                    const parsed = JSON.parse(value);
                    
                    // Additional bot message filtering at consumer level
                    if (this.shouldFilterMessage(parsed)) {
                        console.log(`[Kafka] ⏭ Skipping filtered message at offset ${offset}`);
                        return;
                    }
                    
                    console.log(`[Kafka] 📥 Processing message from ${topic} at offset ${offset}`);
                    await handler(parsed);
                    console.log(`[Kafka] ✅ Successfully processed message at offset ${offset}`);
                } catch (err) {
                    console.error(`[Kafka] ❌ Error processing message from ${topic} at offset ${offset}:`, err);
                    // Log the problematic message for debugging
                    console.error(`[Kafka] 📋 Failed message content:`, message.value?.toString());
                    // Don't throw - let Kafka handle retry based on consumer config
                    // Consider implementing a dead letter queue for persistent failures
                }
            },
        });

        console.log(`[Kafka] ✅ Subscribed to topic: ${topic} (from latest offset)`);
    }

    /**
     * Disconnect both producer and consumer gracefully.
     */
    async disconnect(): Promise<void> {
        const promises: Promise<void>[] = [];

        if (this.isProducerConnected) {
            promises.push(this.producer.disconnect());
            this.isProducerConnected = false;
        }

        if (this.isConsumerConnected) {
            promises.push(this.consumer.disconnect());
            this.isConsumerConnected = false;
        }

        await Promise.all(promises);
        console.log("[Kafka] Disconnected");
    }

    /**
     * Check if producer is connected
     */
    get producerConnected(): boolean {
        return this.isProducerConnected;
    }

    /**
     * Check if consumer is connected
     */
    get consumerConnected(): boolean {
        return this.isConsumerConnected;
    }
}

// Made with Bob
