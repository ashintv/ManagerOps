import { Router } from "express";
import { AgentService } from "../services/agent/agent.service.js";

const agentService = new AgentService();
const router = Router();


router.get("/status/:agentId", (req, res) => {
    const status = agentService.getAgentStatus(req.params.agentId);
    res.json(status);
});


router.post("/create-agent", async (req, res) => {
    try {
        const { agentId } = await agentService.createAgent();
        res.json({ message: "Agent created successfully", agentId });
    } catch (err: any) {
        res.status(500).json({ error: err.message });
    }
});


router.post("/run-agent", async (req, res) => {
    try {
        const { agentId, slackChannel, userPrompt } = req.body;
        const result = await agentService.runAgent(agentId, slackChannel, userPrompt);
        res.json({ message: "Agent run successfully", slackChannel, userPrompt, result });
    } catch (err: any) {
        res.status(500).json({ error: err.message });
    }
});

export default router;

// Made with Bob
