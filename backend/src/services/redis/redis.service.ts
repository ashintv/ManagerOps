import { createClient, type RedisClientType } from "redis";
import { createLogger } from "../../utils/logger.js";

const logger = createLogger("Redis");

/**
 * RedisService
 *
 * Provides three capabilities:
 *  - Cache   : get / set / del with optional TTL
 *  - Pub/Sub : publish messages and subscribe to channels
 *  - Queue   : enqueue (RPUSH) and dequeue (BLPOP) jobs
 */
export class RedisService {
    private client: RedisClientType;
    private subscriber: RedisClientType; // dedicated connection for subscriptions

    constructor(url: string = process.env.REDIS_URL ?? "redis://localhost:6379") {
        this.client = createClient({ url }) as RedisClientType;
        this.subscriber = createClient({ url }) as RedisClientType;

        this.client.on("error", (err: Error) => logger.error("Client error", err));
        this.subscriber.on("error", (err: Error) => logger.error("Subscriber error", err));
    }

    /**
     * Connect both Redis clients. Must be called before using the service.
     */
    async connect(): Promise<void> {
        await Promise.all([this.client.connect(), this.subscriber.connect()]);
    }

    // ─── Cache ────────────────────────────────────────────────────────────────

    /**
     * Store a value in the cache.
     * @param key        Cache key
     * @param value      Value to store (objects are JSON-serialised)
     * @param ttlSeconds Optional TTL in seconds
     */
    async set(key: string, value: unknown, ttlSeconds?: number): Promise<void> {
        const serialised = JSON.stringify(value);
        if (ttlSeconds) {
            await this.client.set(key, serialised, { EX: ttlSeconds });
        } else {
            await this.client.set(key, serialised);
        }
    }

    /**
     * Retrieve a value from the cache.
     * Returns `null` if the key does not exist.
     */
    async get<T = unknown>(key: string): Promise<T | null> {
        const raw = await this.client.get(key);
        if (raw === null) return null;
        return JSON.parse(raw) as T;
    }

    /**
     * Delete one or more keys from the cache.
     */
    async del(...keys: string[]): Promise<number> {
        return this.client.del(keys);
    }

    /**
     * Check whether a key exists in the cache.
     */
    async exists(key: string): Promise<boolean> {
        const count = await this.client.exists(key);
        return count > 0;
    }

    // ─── Pub / Sub ────────────────────────────────────────────────────────────

    /**
     * Publish a message to a channel.
     * @returns Number of subscribers that received the message
     */
    async publish(channel: string, message: unknown): Promise<number> {
        return this.client.publish(channel, JSON.stringify(message));
    }

    /**
     * Subscribe to one or more channels.
     * @param channels Channel name(s) to subscribe to
     * @param handler  Callback invoked with (channel, parsed message)
     */
    async subscribe(
        channels: string | string[],
        handler: (channel: string, message: unknown) => void
    ): Promise<void> {
        const channelList = Array.isArray(channels) ? channels : [channels];

        for (const channel of channelList) {
            await this.subscriber.subscribe(channel, (raw: string) => {
                try {
                    handler(channel, JSON.parse(raw));
                } catch {
                    handler(channel, raw); // pass raw string if not valid JSON
                }
            });
        }
    }

    /**
     * Unsubscribe from one or more channels (or all if none specified).
     */
    async unsubscribe(...channels: string[]): Promise<void> {
        if (channels.length) {
            for (const channel of channels) {
                await this.subscriber.unsubscribe(channel);
            }
        } else {
            await this.subscriber.unsubscribe();
        }
    }

    // ─── Queue ────────────────────────────────────────────────────────────────

    /**
     * Push a job onto the tail of a queue list.
     * @returns Length of the list after the push
     */
    async enqueue(queue: string, job: unknown): Promise<number> {
        return this.client.rPush(queue, JSON.stringify(job));
    }

    /**
     * Blocking pop from the head of a queue list.
     * Waits up to `timeoutSeconds` for an item (0 = wait forever).
     * Returns `null` if the timeout expires with no item.
     */
    async dequeue<T = unknown>(queue: string, timeoutSeconds = 0): Promise<T | null> {
        const result = await this.client.blPop(queue, timeoutSeconds);
        if (!result) return null;
        return JSON.parse(result.element) as T;
    }

    /**
     * Return the current length of a queue without removing items.
     */
    async queueLength(queue: string): Promise<number> {
        return this.client.lLen(queue);
    }

    // ─── Lifecycle ────────────────────────────────────────────────────────────

    /**
     * Gracefully close both Redis connections.
     */
    async disconnect(): Promise<void> {
        await Promise.all([this.client.quit(), this.subscriber.quit()]);
    }
}

// 
