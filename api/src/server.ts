import express from "express";
import cors from "cors";
// import githubRoutes from "./routes/github.route.js";
import agentRoutes from "./routes/agent.route.js";
import projectRoutes from "./routes/project.route.js";
import slackRoutes from "./routes/slack.route.js";

const app = express();

app.use(cors({ origin: "*" }));
app.use(express.json());
// app.use("/api/github", githubRoutes);
app.use("/api/agent", agentRoutes);
app.use("/api/project", projectRoutes);
app.use("/api/slack", slackRoutes);

export default app;