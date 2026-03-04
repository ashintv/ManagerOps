import express from "express";
import agentRoutes from "./routes/agent.route.js";
import projectRoutes from "./routes/project.route.js";
import slackRoutes from "./routes/slack.route.js";
import githubRoutes from "./routes/github.route.js";
import userRoutes from "./routes/user.route.js";
import authRoutes from "./routes/auth.route.js";
import cors from "cors";
const app = express();

app.use(cors({ origin: "*" }));
app.use(express.json());
app.use("/api/auth", authRoutes);
app.use("/api/github", githubRoutes);
app.use("/api/agent", agentRoutes);
app.use("/api/project", projectRoutes);
app.use("/api/slack", slackRoutes);
app.use("/api/user", userRoutes);

export default app;