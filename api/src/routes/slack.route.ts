import { Router } from "express";
import { slack_service } from "../index.js";

const router = Router();


router.get("/members/workspace", async (_req, res) => {
    try {
        const result = await slack_service.listMembersInWorkspace();
        res.json(JSON.parse(result));
    } catch (err: any) {
        res.status(500).json({ error: err.message });
    }
});

/** GET /api/slack/members/channel/:channelId */
router.get("/members/channel/:channelId", async (req, res) => {
    try {
        const result = await slack_service.listMembersInChannel(req.params.channelId);
        res.json(JSON.parse(result));
    } catch (err: any) {
        res.status(500).json({ error: err.message });
    }
});

export default router;

// Made with Bob