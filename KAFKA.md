# Kafka Service Implementation Guide

## Table of Contents
1. [Overview](#overview)
2. [Architecture](#architecture)
3. [Core Components](#core-components)
4. [Message Flow](#message-flow)
5. [Implementation Details](#implementation-details)
6. [Configuration](#configuration)
7. [Usage Examples](#usage-examples)
8. [Best Practices](#best-practices)
9. [Troubleshooting](#troubleshooting)

---

## Overview

The Kafka service in M-ops replaces the traditional Redis queue system with a robust, scalable message queue implementation using Apache Kafka. It provides:

- **Producer-Consumer Pattern**: Decouples message producers (Slack events) from consumers (Agent service)
- **Message Filtering**: Automatically filters bot messages and LLM responses to prevent infinite loops
- **Reliability**: Built-in retry mechanisms and offset management
- **Scalability**: Handles high-throughput message processing
- **Fault Tolerance**: Automatic reconnection and error handling

### Why Kafka?

Kafka was chosen over Redis for several reasons:
- **Durability**: Messages are persisted to disk, preventing data loss
- **Scalability**: Can handle millions of messages per second
- **Replay Capability**: Can replay messages from any point in time
- **Distributed Architecture**: Built for distributed systems
- **Consumer Groups**: Multiple consumers can process messages in parallel

---

## Architecture

### System Components

```
┌─────────────────┐
│  Slack Events   │
│  (WebSocket)    │
└────────┬────────┘
         │
         ▼
┌─────────────────┐
│ SlackRawSocket  │ ◄─── Receives real-time events
│   (Producer)    │
└────────┬────────┘
         │
         │ sendMessage()
         ▼
┌─────────────────┐
│  Kafka Broker   │ ◄─── Message queue (topic: SLACK_QUEUE)
│  (localhost:9092)│
└────────┬────────┘
         │
         │ subscribe()
         ▼
┌─────────────────┐
│  AgentService   │ ◄─── Processes messages
│   (Consumer)    │
└────────┬────────┘
         │
         ▼
┌─────────────────┐
│  LLM Response   │ ◄─── Sends back to Slack
│  (via Tools)    │
└─────────────────┘
```

### Docker Infrastructure

The Kafka setup requires three containers (defined in [`docker-compose.yml`](api/docker-compose.yml:40-67)):

1. **Zookeeper** (port 2181): Manages Kafka cluster metadata
2. **Kafka Broker** (ports 9092, 9093): Message broker
3. **Application**: Produces and consumes messages

---

## Core Components

### 1. KafkaService Class

Located in [`api/src/services/kafka/kafka.service.ts`](api/src/services/kafka/kafka.service.ts:13-241)

#### Key Properties

```typescript
private kafka: Kafka;              // KafkaJS client instance
private producer: Producer;        // Message producer
private consumer: Consumer;        // Message consumer
private isProducerConnected: boolean;
private isConsumerConnected: boolean;
private botUserId: string | null;  // For message filtering
```

#### Constructor Configuration

```typescript
constructor(
    brokers: string[] = [process.env.KAFKA_BROKERS ?? "localhost:9092"],
    clientId: string = "mops-service"
)
```

**Parameters:**
- `brokers`: Array of Kafka broker addresses
- `clientId`: Unique identifier for this Kafka client

**Configuration Options:**
- **Retry Strategy**: 8 retries with 100ms initial delay
- **Consumer Group**: `${clientId}-group` (enables load balancing)
- **Session Timeout**: 30 seconds
- **Heartbeat Interval**: 3 seconds
- **Auto Topic Creation**: Enabled

---

## Message Flow

### 1. Message Production (Slack → Kafka)

**Flow:**
```
Slack Event → SlackRawSocket → KafkaService.sendMessage() → Kafka Topic
```

**Implementation in [`slack.events.new.ts`](api/src/services/slack/slack.events.new.ts:1-100):**

```typescript
// Slack receives message
private async handleMessage(envelope: any) {
    const message: SlackQueueMessage = {
        envelopeId: envelope.envelope_id,
        eventType: event.type,
        userId: event.user,
        channelId: event.channel,
        text: event.text,
        ts: event.ts,
        threadTs: event.thread_ts,
        // ... more fields
    };
    
    // Send to Kafka (with filtering)
    await this.kafka.sendMessage(CHANNELS.SLACK_QUEUE, message);
}
```

### 2. Message Filtering

**Purpose:** Prevent infinite loops by filtering out bot messages and LLM responses

**Filter Criteria (in [`kafka.service.ts`](api/src/services/kafka/kafka.service.ts:63-94)):**

```typescript
private shouldFilterMessage(message: any): boolean {
    // 1. Filter bot messages by user ID
    if (this.botUserId && message.userId === this.botUserId) {
        return true;
    }
    
    // 2. Filter messages with bot_id
    if (message.raw?.bot_id) {
        return true;
    }
    
    // 3. Filter messages with bot_profile
    if (message.raw?.bot_profile) {
        return true;
    }
    
    // 4. Filter system messages (except thread_broadcast)
    if (message.raw?.subtype && message.raw.subtype !== 'thread_broadcast') {
        return true;
    }
    
    return false;
}
```

**Filtering Levels:**
1. **Producer Level**: Before sending to Kafka
2. **Consumer Level**: When processing from Kafka (double-check)

### 3. Message Consumption (Kafka → Agent)

**Flow:**
```
Kafka Topic → KafkaService.subscribe() → AgentService.startRuntime() → LLM Processing
```

**Implementation in [`agent.service.ts`](api/src/services/agent/agent.service.ts:104-192):**

```typescript
async startRuntime(): Promise<void> {
    await this.kafka.connectConsumer();
    
    await this.kafka.subscribe(CHANNELS.SLACK_QUEUE, async (message: unknown) => {
        const job = message as SlackQueueMessage;
        
        // Validate and filter
        if (!job.channelId || !job.userId) return;
        if (job.raw?.bot_id) return;
        
        // Build agent and process
        const agent = await this.buildAgent(job.channelId);
        const result = await agent.invoke({
            messages: [{ role: "user", content: job.text }]
        });
        
        // Agent uses tools to respond (not manual send)
    });
}
```

---

## Implementation Details

### Producer Methods

#### 1. `connectProducer()`

**Purpose:** Establish connection to Kafka broker for sending messages

```typescript
async connectProducer(): Promise<void> {
    if (this.isProducerConnected) return;
    await this.producer.connect();
    this.isProducerConnected = true;
    console.log("[Kafka] Producer connected");
}
```

**When to Call:** During application startup, before sending any messages

#### 2. `sendMessage(topic, message, skipFilter)`

**Purpose:** Send a message to a Kafka topic with optional filtering

```typescript
async sendMessage(
    topic: string,
    message: unknown,
    skipFilter = false
): Promise<void> {
    // Check connection
    if (!this.isProducerConnected) {
        throw new Error("[Kafka] Producer not connected");
    }
    
    // Apply filtering (unless skipped)
    if (!skipFilter && this.shouldFilterMessage(message)) {
        console.log(`[Kafka] ⏭ Message filtered`);
        return;
    }
    
    // Send to Kafka
    await this.producer.send({
        topic,
        messages: [{
            value: JSON.stringify(message),
            timestamp: Date.now().toString(),
        }],
    });
}
```

**Parameters:**
- `topic`: Kafka topic name (e.g., "SLACK_QUEUE")
- `message`: Message payload (will be JSON-serialized)
- `skipFilter`: Bypass filtering (default: false)

### Consumer Methods

#### 1. `connectConsumer()`

**Purpose:** Establish connection to Kafka broker for receiving messages

```typescript
async connectConsumer(): Promise<void> {
    if (this.isConsumerConnected) return;
    await this.consumer.connect();
    this.isConsumerConnected = true;
    console.log("[Kafka] Consumer connected");
}
```

#### 2. `subscribe(topic, handler)`

**Purpose:** Subscribe to a topic and process messages with a handler function

```typescript
async subscribe(
    topic: string,
    handler: (message: unknown) => Promise<void>
): Promise<void> {
    // Subscribe from latest offset (avoid replaying old messages)
    await this.consumer.subscribe({
        topic,
        fromBeginning: false  // Start from latest
    });
    
    await this.consumer.run({
        autoCommit: true,              // Auto-commit offsets
        autoCommitInterval: 5000,      // Commit every 5 seconds
        autoCommitThreshold: 1,        // Commit after 1 message
        eachMessage: async ({ topic, partition, message }) => {
            const value = message.value?.toString();
            const parsed = JSON.parse(value);
            
            // Additional filtering at consumer level
            if (this.shouldFilterMessage(parsed)) {
                return;
            }
            
            // Process message
            await handler(parsed);
        },
    });
}
```

**Key Features:**
- **Auto-commit**: Automatically commits offsets after processing
- **Error Handling**: Logs errors but doesn't throw (prevents consumer crash)
- **Offset Management**: Prevents message replay on restart

---

## Configuration

### Environment Variables

Required in [`.env`](api/.env):

```bash
# Kafka Configuration
KAFKA_BROKERS=localhost:9092

# Slack Configuration (for filtering)
SLACK_BOT_USER_ID=U0AHVQFG90C
SLACK_BOT_TOKEN=xoxb-your-token
SLACK_APP_TOKEN=xapp-your-token
```

### Docker Compose Configuration

From [`docker-compose.yml`](api/docker-compose.yml:40-67):

```yaml
kafka:
  image: confluentinc/cp-kafka:7.5.0
  container_name: mops-kafka
  depends_on:
    - zookeeper
  ports:
    - "9092:9092"  # External access
    - "9093:9093"  # Internal access
  environment:
    KAFKA_BROKER_ID: 1
    KAFKA_ZOOKEEPER_CONNECT: zookeeper:2181
    KAFKA_ADVERTISED_LISTENERS: PLAINTEXT://localhost:9092,PLAINTEXT_INTERNAL://kafka:9093
    KAFKA_OFFSETS_TOPIC_REPLICATION_FACTOR: 1
    KAFKA_AUTO_CREATE_TOPICS_ENABLE: "true"
    KAFKA_NUM_PARTITIONS: 1
```

### Topic Configuration

Topics are defined in [`channels.config.ts`](api/src/config/channels.config.ts):

```typescript
export const CHANNELS = {
    SLACK_QUEUE: "SLACK_QUEUE",  // Main message queue
    // Add more topics as needed
};
```

---

## Usage Examples

### Example 1: Initialize Kafka Service

From [`index.ts`](api/src/index.ts:1-87):

```typescript
import { KafkaService } from "./services/kafka/kafka.service.js";

// Create instance
export const kafka_service = new KafkaService();

// On startup
app.listen(3000, async () => {
    // 1. Connect producer
    await kafka_service.connectProducer();
    
    // 2. Set bot user ID for filtering
    const botUserId = process.env.SLACK_BOT_USER_ID;
    if (botUserId) {
        kafka_service.setBotUserId(botUserId);
    }
    
    // 3. Attach to services
    slack_service.setKafka(kafka_service);
    agent_service.setKafka(kafka_service);
    
    // 4. Start consumer
    await agent_service.startRuntime();
    
    // 5. Start Slack listener
    await slack_service.start();
});
```

### Example 2: Send Message to Kafka

```typescript
// In SlackRawSocket
const message: SlackQueueMessage = {
    envelopeId: "abc123",
    eventType: "message",
    userId: "U123456",
    channelId: "C123456",
    text: "Hello, bot!",
    ts: "1234567890.123456",
    teamId: "T123456",
    enqueuedAt: new Date().toISOString(),
    raw: event,
};

await kafka_service.sendMessage(CHANNELS.SLACK_QUEUE, message);
```

### Example 3: Consume Messages

```typescript
// In AgentService
await kafka_service.subscribe(
    CHANNELS.SLACK_QUEUE,
    async (message: unknown) => {
        const job = message as SlackQueueMessage;
        
        // Process message
        const agent = await this.buildAgent(job.channelId);
        await agent.invoke({
            messages: [{ role: "user", content: job.text }]
        });
    }
);
```

---

## Best Practices

### 1. Connection Management

✅ **DO:**
- Connect producer before sending messages
- Connect consumer before subscribing
- Use connection status checks
- Handle connection errors gracefully

❌ **DON'T:**
- Send messages without connecting producer
- Subscribe without connecting consumer
- Ignore connection errors

### 2. Message Filtering

✅ **DO:**
- Set bot user ID immediately after connecting
- Filter at both producer and consumer levels
- Log filtered messages for debugging
- Use skipFilter sparingly and intentionally

❌ **DON'T:**
- Skip filtering for bot messages
- Assume filtering is perfect (double-check at consumer)
- Remove filtering logic without understanding implications

### 3. Error Handling

✅ **DO:**
- Log all errors with context
- Implement retry logic for transient failures
- Use try-catch blocks around message processing
- Consider dead letter queues for persistent failures

❌ **DON'T:**
- Throw errors in consumer handlers (crashes consumer)
- Ignore error logs
- Retry indefinitely without backoff

### 4. Offset Management

✅ **DO:**
- Use `fromBeginning: false` to avoid replaying old messages
- Enable auto-commit for reliability
- Set appropriate commit intervals
- Monitor consumer lag

❌ **DON'T:**
- Use `fromBeginning: true` in production (replays all messages)
- Disable auto-commit without manual commit logic
- Ignore offset commit failures

### 5. Performance Optimization

✅ **DO:**
- Use appropriate batch sizes
- Monitor message processing time
- Scale consumers horizontally if needed
- Use compression for large messages

❌ **DON'T:**
- Process messages synchronously without batching
- Block the consumer with long-running operations
- Ignore performance metrics

---

## Troubleshooting

### Issue 1: Messages Not Being Consumed

**Symptoms:**
- Producer sends messages successfully
- Consumer doesn't receive messages
- No error logs

**Solutions:**
1. Check consumer connection: `kafka_service.consumerConnected`
2. Verify topic name matches between producer and consumer
3. Check consumer group ID
4. Verify Kafka broker is running: `docker ps | grep kafka`
5. Check consumer logs for subscription confirmation

### Issue 2: Duplicate Message Processing

**Symptoms:**
- Same message processed multiple times
- Agent responds multiple times to same Slack message

**Solutions:**
1. Verify auto-commit is enabled
2. Check offset commit interval
3. Ensure consumer doesn't crash during processing
4. Verify envelope ID deduplication in Slack service
5. Check bot message filtering is working

### Issue 3: Infinite Loop (Bot Responding to Itself)

**Symptoms:**
- Bot keeps responding to its own messages
- Rapid message generation
- High CPU usage

**Solutions:**
1. Verify `SLACK_BOT_USER_ID` is set correctly
2. Check `setBotUserId()` was called
3. Verify filtering logic in `shouldFilterMessage()`
4. Check both producer and consumer filtering
5. Review Slack event payload for bot indicators

### Issue 4: Consumer Lag

**Symptoms:**
- Slow message processing
- Growing backlog of unprocessed messages
- Delayed responses

**Solutions:**
1. Increase consumer instances (horizontal scaling)
2. Optimize message processing logic
3. Increase partition count for parallel processing
4. Monitor and tune consumer configuration
5. Check for blocking operations in handler

### Issue 5: Connection Failures

**Symptoms:**
- "Producer not connected" errors
- "Consumer not connected" errors
- Connection timeouts

**Solutions:**
1. Verify Kafka broker is running
2. Check network connectivity to broker
3. Verify broker address in environment variables
4. Check Docker network configuration
5. Review Kafka broker logs

### Debugging Commands

```bash
# Check Kafka container status
docker ps | grep kafka

# View Kafka logs
docker logs mops-kafka

# List topics
docker exec mops-kafka kafka-topics --list --bootstrap-server localhost:9092

# Describe topic
docker exec mops-kafka kafka-topics --describe --topic SLACK_QUEUE --bootstrap-server localhost:9092

# View consumer groups
docker exec mops-kafka kafka-consumer-groups --list --bootstrap-server localhost:9092

# Check consumer lag
docker exec mops-kafka kafka-consumer-groups --describe --group mops-service-group --bootstrap-server localhost:9092
```

---

## Advanced Topics

### Message Serialization

Messages are JSON-serialized before sending:

```typescript
messages: [{
    value: JSON.stringify(message),
    timestamp: Date.now().toString(),
}]
```

**Considerations:**
- Large messages may need compression
- Binary data requires base64 encoding
- Consider using Avro or Protobuf for schema evolution

### Consumer Groups

Consumer groups enable parallel processing:

```typescript
this.consumer = this.kafka.consumer({
    groupId: `${clientId}-group`,
});
```

**Benefits:**
- Load balancing across multiple consumers
- Fault tolerance (if one consumer fails, others continue)
- Scalability (add more consumers to handle load)

### Offset Management

Offsets track message consumption progress:

```typescript
autoCommit: true,              // Automatically commit offsets
autoCommitInterval: 5000,      // Commit every 5 seconds
autoCommitThreshold: 1,        // Commit after 1 message
```

**Strategies:**
- **Auto-commit**: Simple, but may lose messages on crash
- **Manual commit**: More control, but requires careful implementation
- **At-least-once**: Messages may be processed multiple times
- **At-most-once**: Messages may be lost but never duplicated

---

## Future Enhancements

### Potential Improvements

1. **Dead Letter Queue**: Handle persistent failures
2. **Message Retry Logic**: Exponential backoff for failed messages
3. **Monitoring**: Prometheus metrics for message throughput
4. **Schema Registry**: Validate message schemas
5. **Compression**: Reduce network bandwidth
6. **Partitioning**: Scale horizontally with multiple partitions
7. **Transaction Support**: Ensure exactly-once semantics
8. **Message Prioritization**: Process urgent messages first

---

## References

- [KafkaJS Documentation](https://kafka.js.org/)
- [Apache Kafka Documentation](https://kafka.apache.org/documentation/)
- [Confluent Kafka Guide](https://docs.confluent.io/)
- [M-ops Architecture](ARCHITECTURE.md)
- [M-ops Data Flow](DATA_FLOW.md)

---

**Last Updated:** 2026-03-06  
**Version:** 1.0.0  
**Maintainer:** M-ops Team