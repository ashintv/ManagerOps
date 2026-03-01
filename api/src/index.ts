import "dotenv/config";
import app from "./server.js";
import { RedisService } from "./services/redis/redis.service.js";
import { Slack } from "./services/slack/slack.service.js";
import { AgentService } from "./services/agent/agent.service.js";
import { GitHubService } from "./services/github/github.service.js";



// import { SlackRawSocket } from "./services/slack/slack.events.js"; 
export const redis_service = new RedisService();
export const slack_service = new Slack(redis_service);
export const git_service = new GitHubService();
export const agent_service = new AgentService(redis_service , git_service);
// const slackRawSocket = new SlackRawSocket(redis);
app.listen(3000, async () => {
    console.log(`Server running on port 3000`);
    await redis_service.connect();
    console.log("[Redis] Connected");
    await slack_service.startListener();
    await slack_service.startListener();
});
