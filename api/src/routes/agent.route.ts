import { Router } from "express";
import { agent_service } from "../index.js";


const router = Router();


// router.get("/status/:agentId", (req, res) => {
//     const status = agent_service.getAgentStatus(req.params.agentId);
//     res.json(status);
// });


// router.post("/create-agent", async (req, res) => {
//     try {
//         const agent = await agent_service.createAgent(req.body.channel);
//         res.json({ message: "Agent created successfully", agentId });
//     } catch (err: any) {
//         res.status(500).json({ error: err.message });
//     }
// });



// run agent direclty
router.post("/run-agent", async (req, res) => {
    try {
        const { agentId, slackChannel, userPrompt } = req.body;
        const agent = await agent_service.createAgent(req.body.channel);
        const result = await agent.invoke({
            "message": userPrompt
        });


        res.json({ message: "Agent run successfully", slackChannel, userPrompt, result });
        
    } catch (err: any) {
        res.status(500).json({ error: err.message });
    }
});

export default router;

// Made with Bob
