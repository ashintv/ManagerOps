import { Router, type Request, type Response } from "express";
import { slack_service } from "../index.js";

const router = Router();

/**
 * GET /api/slack/channels
 * Returns all channels the bot has access to.
 */
router.get("/channels", async (_req: Request, res: Response) => {
    try {
        const result = await slack_service.listChannels();
        const parsed = JSON.parse(result);
        if (!parsed.ok) {
            return res.status(502).json({ error: parsed.error ?? "Slack API error" });
        }
        // Return a simplified list: id + name
        const channels = (parsed.channels ?? []).map((c: any) => ({
            id: c.id,
            name: c.name,
            is_private: c.is_private ?? false,
            num_members: c.num_members ?? 0,
        }));
        return res.json({ channels });
    } catch (err: any) {
        return res.status(500).json({ error: err?.message ?? String(err) });
    }
});

/**
 * GET /api/slack/members/workspace
 * Returns all members in the Slack workspace (paginated internally).
 */
router.get("/members/workspace", async (_req: Request, res: Response) => {
    try {
        const result = await slack_service.getWorkspaceMembers();
        const parsed = JSON.parse(result);
        if (!parsed.ok) {
            return res.status(502).json({ error: parsed.error ?? "Slack API error" });
        }
        return res.json({ members: parsed.members });
    } catch (err: any) {
        return res.status(500).json({ error: err?.message ?? String(err) });
    }
});

/**
 * GET /api/slack/members/channel/:channelId
 * Returns all member IDs in the given Slack channel.
 */
router.get("/members/channel/:channelId", async (req: Request, res: Response) => {
    const channelId = req.params.channelId as string;
    if (!channelId) {
        return res.status(400).json({ error: "channelId is required" });
    }
    try {
        const result = await slack_service.getChannelMembers(channelId);
        const parsed = JSON.parse(result);
        if (!parsed.ok) {
            return res.status(502).json({ error: parsed.error ?? "Slack API error" });
        }
        return res.json({ members: parsed.members });
    } catch (err: any) {
        return res.status(500).json({ error: err?.message ?? String(err) });
    }
});

export default router;

// Made with Bob
