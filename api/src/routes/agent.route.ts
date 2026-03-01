import { Router } from "express";
import { z } from "zod";
import { agent_service } from "../index.js";

const router = Router();

// ─── Zod Schemas ──────────────────────────────────────────────────────────────

const RunAgentSchema = z.object({
    slackChannel: z.string().min(1, "slackChannel is required"),
    userPrompt:   z.string().min(1, "userPrompt is required"),
});

/**
 * POST /api/agent/run
 * Body: { slackChannel: string, userPrompt: string }
 *
 * Builds an agent for the given channel on the fly, invokes it with the user prompt,
 * and returns the agent's response. No pre-created agentId needed.
 */
router.post("/run", async (req, res) => {
    const parsed = RunAgentSchema.safeParse(req.body);
    if (!parsed.success) {
        res.status(400).json({ error: "Validation failed", issues: parsed.error.flatten() });
        return;
    }
    try {
        const { slackChannel, userPrompt } = parsed.data;
        const result = await agent_service.runAgent(slackChannel, userPrompt);
        res.json({ message: "Agent run successfully", slackChannel, userPrompt, result });
    } catch (err: any) {
        res.status(500).json({ error: err.message });
    }
});

/**
 * POST /api/agent/ingest
 * Body: { channelId: string, filename: string, content: string }
 *
 * Chunks the document, embeds it with nomic-embed-text via Ollama,
 * stores all chunks in Milvus, and returns the generated docId.
 */
router.post("/ingest", async (req, res) => {
    try {
        const { channelId, filename, content } = req.body as {
            channelId: string;
            filename: string;
            content: string;
        };

        if (!channelId || !filename || !content) {
            res.status(400).json({ error: "channelId, filename, and content are required" });
            return;
        }

        const docId = await agent_service.ingestDocument(content, filename, channelId);
        res.json({ docId, filename, channelId, message: "Document ingested successfully" });
    } catch (err: any) {
        res.status(500).json({ error: err.message });
    }
});

/**
 * POST /api/agent/search
 * Body: { query: string, channelId?: string, topK?: number }
 *
 * Semantic search over ingested documents.
 */
router.post("/search", async (req, res) => {
    try {
        const { query, channelId, topK } = req.body as {
            query: string;
            channelId?: string;
            topK?: number;
        };

        if (!query) {
            res.status(400).json({ error: "query is required" });
            return;
        }

        const results = await agent_service.searchDocuments(query, channelId, topK ?? 5);
        res.json({ results });
    } catch (err: any) {
        res.status(500).json({ error: err.message });
    }
});

export default router;

// Made with Bob
