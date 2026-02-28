import "dotenv/config";
import app from "./server.js";
import { RedisService } from "./services/redis/redis.service.js";
import { Slack } from "./services/slack/slack.service.js";
import { AgentService } from "./services/agent/agent.service.js";
import { SlackRawSocket } from "./services/slack/slack.events.js"; 
const redis = new RedisService();
// const slack = new Slack(redis);
// const agent = new AgentService(redis);
const slackRawSocket = new SlackRawSocket();
app.listen(3000, async () => {
    console.log(`Server running on port 3000`);

    await redis.connect();
    console.log("[Redis] Connected");
    await slackRawSocket.start();
    // await agent.start();
    
    // await slack.startListener();
});

// Made with Bob
