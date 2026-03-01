import express from "express";
// import githubRoutes from "./routes/github.route.js";
import agentRoutes from "./routes/agent.route.js";
const app = express();

app.use(express.json());
// app.use("/api/github", githubRoutes);
app.use("/api/agent", agentRoutes);
export default app;