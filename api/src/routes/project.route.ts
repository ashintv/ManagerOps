import { Router } from "express";
import { z } from "zod";
import { slack_service } from "../index.js";

const router = Router();

// ─── Zod Schemas ──────────────────────────────────────────────────────────────

const UserSchema = z.object({
    slackId: z.string().min(1, "slackId is required"),
    slackName: z.string().min(1, "slackName is required"),
    name: z.string().optional(),
    email: z.string().email().optional(),
    role: z.string().optional(),
    skills: z.array(z.string()).default([]),
    specializations: z.array(z.string()).default([]),
    experience: z
        .object({
            years: z.number().nonnegative().optional(),
            level: z.enum(["junior", "mid", "senior", "lead", "principal"]).optional(),
            summary: z.string().optional(),
        })
        .optional(),
    timezone: z.string().optional(),
    availability: z.enum(["full-time", "part-time", "contract", "unavailable"]).optional(),
    github: z.string().optional(),
    metadata: z.record(z.string(), z.unknown()).optional(),
});

const GitSchema = z.object({
    token: z.string().min(1, "git.token is required"),
    repoName: z.string().min(1, "git.repoName is required"),
    user: z.string().min(1, "git.user is required"),
    org: z.string().optional(),
    branch: z.string().default("main"),
    private: z.boolean().default(true),
});

const ProjectMetadataSchema = z.object({
    title: z.string().min(1, "metadata.title is required"),
    description: z.string().min(1, "metadata.description is required"),
    tags: z.array(z.string()).default([]),
    priority: z.enum(["low", "medium", "high", "critical"]).default("medium"),
    status: z.enum(["planning", "active", "paused", "completed", "archived"]).default("planning"),
    startDate: z.string().datetime().optional(),
    endDate: z.string().datetime().optional(),
    slackChannel: z.string().optional(),
});

const CreateProjectSchema = z.object({
    users: z.array(UserSchema).min(1, "At least one user is required"),
    invited: z.array(UserSchema).default([]),
    pending: z.array(UserSchema).default([]),
    metadata: ProjectMetadataSchema,
    git: GitSchema,
});

// ─── Routes ───────────────────────────────────────────────────────────────────

/**
 * POST /api/project
 * Create a new project with team members, git config, and metadata.
 */
router.post("/", async (req, res) => {
    const parsed = CreateProjectSchema.safeParse(req.body);

    if (!parsed.success) {
        res.status(400).json({
            error: "Validation failed",
            issues: parsed.error.flatten(),
        });
        return;
    }

    const { users, invited, pending, metadata, git } = parsed.data;

    try {
        // TODO: persist project to DB / Redis
        res.status(201).json({
            message: "Project created successfully",
            project: {
                metadata,
                git: { repoName: git.repoName, user: git.user, org: git.org, branch: git.branch },
                team: {
                    users: users.map((u) => ({ slackId: u.slackId, slackName: u.slackName, role: u.role })),
                    invited: invited.map((u) => ({ slackId: u.slackId, slackName: u.slackName })),
                    pending: pending.map((u) => ({ slackId: u.slackId, slackName: u.slackName })),
                },
            },
        });
    } catch (err: any) {
        res.status(500).json({ error: err.message });
    }
});

/**
 * GET /api/project/workspace-members
 * Fetch all members in the Slack workspace using SlackRawSocket.
 */
router.get("/workspace-members", async (_req, res) => {
    try {
        const result = await slack_service.getWorkspaceMembers();
        const parsed = JSON.parse(result);

        if (!parsed.ok) {
            res.status(502).json({ error: "Slack API error", detail: parsed.error });
            return;
        }

        const members = (parsed.members as any[])
            .filter((m) => !m.is_bot && !m.deleted && m.id !== "USLACKBOT")
            .map((m) => ({
                slackId: m.id,
                slackName: m.name,
                displayName: m.profile?.display_name || m.real_name,
                realName: m.real_name,
                email: m.profile?.email,
                title: m.profile?.title,
                timezone: m.tz,
                isAdmin: m.is_admin,
                isOwner: m.is_owner,
                avatar: m.profile?.image_72,
            }));

        res.json({ count: members.length, members });
    } catch (err: any) {
        res.status(500).json({ error: err.message });
    }
});

export default router;

// Made with Bob