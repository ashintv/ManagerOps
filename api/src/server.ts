import express from "express";
// import githubRoutes from "./routes/github.route.js";
import agentRoutes from "./routes/agent.route.js";
import projectRoutes from "./routes/project.route.js";

const app = express();

app.use(express.json());
// app.use("/api/github", githubRoutes);
app.use("/api/agent", agentRoutes);
app.use("/api/project", projectRoutes);

export default app;