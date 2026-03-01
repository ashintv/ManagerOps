import { Router } from "express";
import { z } from "zod";
import { GitHubService } from "../services/github/github.service.js";
import type { Credentials } from "../types.js";

const router = Router();
const githubService = new GitHubService();

// ─── Credential helper ────────────────────────────────────────────────────────

/**
 * Extract GitHub credentials from request headers or body.
 * Headers take priority; body fields are used as fallback.
 * Falls back to environment variables as last resort.
 */
function extractCredentials(req: any): Credentials {
    return {
        token: (req.headers["x-github-token"] as string) ?? req.body?.token ?? process.env.GITHUB_TOKEN ?? "",
        owner: (req.headers["x-github-owner"] as string) ?? req.body?.owner ?? process.env.GITHUB_OWNER ?? "",
        repo:  (req.headers["x-github-repo"]  as string) ?? req.body?.repo  ?? process.env.GITHUB_REPO  ?? "",
    };
}

// ─── Routes ───────────────────────────────────────────────────────────────────

/**
 * GET /api/github/pull-requests?state=open|closed|all
 * List pull requests for the configured repository.
 */
router.get("/pull-requests", async (req, res) => {
    try {
        const state = (req.query.state as "open" | "closed" | "all") ?? "open";
        const cred = extractCredentials(req);

        if (!cred.token || !cred.owner || !cred.repo) {
            res.status(400).json({ error: "GitHub credentials are required (token, owner, repo)" });
            return;
        }

        const prs = await githubService.listPullRequests(cred, state);
        res.json({ count: prs.length, pullRequests: prs });
    } catch (err: any) {
        res.status(500).json({ error: err.message });
    }
});

/**
 * GET /api/github/issues?state=open|closed|all
 * List issues for the configured repository.
 */
router.get("/issues", async (req, res) => {
    try {
        const state = (req.query.state as "open" | "closed" | "all") ?? "open";
        const cred = extractCredentials(req);

        if (!cred.token || !cred.owner || !cred.repo) {
            res.status(400).json({ error: "GitHub credentials are required (token, owner, repo)" });
            return;
        }

        const issues = await githubService.listIssues(cred, state);
        res.json({ count: issues.length, issues });
    } catch (err: any) {
        res.status(500).json({ error: err.message });
    }
});

/**
 * POST /api/github/issues
 * Create a new GitHub issue.
 * Body: { title: string, body: string, token?: string, owner?: string, repo?: string }
 */
router.post("/issues", async (req, res) => {
    try {
        const parsed = z.object({
            title: z.string().min(1, "title is required"),
            body:  z.string().default(""),
        }).safeParse(req.body);

        if (!parsed.success) {
            res.status(400).json({ error: "Validation failed", issues: parsed.error.flatten() });
            return;
        }

        const cred = extractCredentials(req);
        if (!cred.token || !cred.owner || !cred.repo) {
            res.status(400).json({ error: "GitHub credentials are required (token, owner, repo)" });
            return;
        }

        const issue = await githubService.createIssue(cred, parsed.data.title, parsed.data.body);
        res.status(201).json({ message: "Issue created", issue });
    } catch (err: any) {
        res.status(500).json({ error: err.message });
    }
});

/**
 * GET /api/github/commits?branch=main
 * List recent commits for a branch.
 */
router.get("/commits", async (req, res) => {
    try {
        const branch = (req.query.branch as string) ?? "main";
        const cred = extractCredentials(req);

        if (!cred.token || !cred.owner || !cred.repo) {
            res.status(400).json({ error: "GitHub credentials are required (token, owner, repo)" });
            return;
        }

        const commits = await githubService.listCommits(cred, branch);
        res.json({ count: commits.length, commits });
    } catch (err: any) {
        res.status(500).json({ error: err.message });
    }
});

/**
 * GET /api/github/repo
 * Get repository metadata.
 */
router.get("/repo", async (req, res) => {
    try {
        const cred = extractCredentials(req);

        if (!cred.token || !cred.owner || !cred.repo) {
            res.status(400).json({ error: "GitHub credentials are required (token, owner, repo)" });
            return;
        }

        const info = await githubService.getRepoInfo(cred);
        res.json({ repo: info });
    } catch (err: any) {
        res.status(500).json({ error: err.message });
    }
});

export default router;

// Made with Bob
