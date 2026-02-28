import "dotenv/config";
import app from "./server.js";
import { RedisService } from "./services/redis/redis.service.js";
import { SlackRawSocket } from "./services/slack/slack.events.new.js"; 
const redis = new RedisService();

const slackRawSocket = new SlackRawSocket();
app.listen(3000, async () => {
    console.log(`Server running on port 3000`);

    await redis.connect();
    console.log("[Redis] Connected");
    await slackRawSocket.start();
});
