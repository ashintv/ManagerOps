import express from "express";
import githubRoutes from "./routes/github.route.js";

const app = express();

app.use(express.json());
app.use("/api/github", githubRoutes);

export default app;