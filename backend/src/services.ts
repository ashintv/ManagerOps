import "dotenv/config";
import { RedisService } from "./services/redis/redis.service.js";
import { KafkaService } from "./services/kafka/kafka.service.js";
import { AgentService } from "./services/agent/agent.service.js";
import { GitHubService } from "./services/github/github.service.js";
import { SlackRawSocket } from "./services/slack/slack.events.new.js";

/**
 * Shared service instances used across the application.
 * These are initialized once and reused by all modules.
 */
export const redis_service = new RedisService();
export const kafka_service = new KafkaService();
export const git_service = new GitHubService();
export const agent_service = new AgentService(redis_service, git_service);
export const slack_service = new SlackRawSocket();

// Made with Bob
