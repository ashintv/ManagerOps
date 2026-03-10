import "dotenv/config";
import { RedisService } from "./services/redis/redis.service.js";
import { KafkaService } from "./services/kafka/kafka.service.js";
import { AgentService } from "./services/agent/agent.service.js";
import { GitHubService } from "./services/github/github.service.js";
import { SlackRawSocket } from "./services/slack/slack.events.new.js";


export const redis_service = new RedisService();
export const kafka_service = new KafkaService();
export const slack_service = new SlackRawSocket();
export const git_service = new GitHubService();
export const agent_service = new AgentService(redis_service, git_service);




