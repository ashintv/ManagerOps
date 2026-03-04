import "dotenv/config";
import app from "./server.js";
import { RedisService } from "./services/redis/redis.service.js";
import { AgentService } from "./services/agent/agent.service.js";
import { GitHubService } from "./services/github/github.service.js";
import { SlackRawSocket } from "./services/slack/slack.events.new.js";
import { connectDB } from "./db/mongo.js";

export const redis_service = new RedisService();
export const slack_service = new SlackRawSocket();
export const git_service = new GitHubService();
export const agent_service = new AgentService(redis_service, git_service);

app.listen(3000, async () => {
    console.log(`Server running on port 3000`);

    // Connect to MongoDB
    await connectDB();

    await redis_service.connect();
    console.log("[Redis] Connected");

    // Attach Redis to Slack service so incoming events can be enqueued to SLACK_QUEUE
    slack_service.setRedis(redis_service);

    // Start Slack Socket Mode listener — enqueues all incoming events to SLACK_QUEUE
    await slack_service.start();

    // Start agent runtime loop — dequeues from SLACK_QUEUE and invokes agent per channel
    // Runs in background (non-blocking — intentionally not awaited)
    agent_service.startRuntime().catch((err) => {
        console.error("[AgentService] ✘ Runtime loop crashed:", err);
    });
});


