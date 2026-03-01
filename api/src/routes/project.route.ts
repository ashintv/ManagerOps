import { Router } from "express";
import { z } from "zod";
import { slack_service, redis_service } from "../index.js";
import { CHANNELS } from "../config/channels.config.js";
import type { SlackQueueMessage } from "../types.js";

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

// ─── Helpers ──────────────────────────────────────────────────────────────────

/**
 * Convert a project title into a valid Slack channel name.
 * Rules: lowercase, alphanumeric + hyphens/underscores only, max 80 chars.
 */
function slugifyTitle(title: string): string {
    return title
        .toLowerCase()
        .replace(/[^a-z0-9-_]/g, "-")
        .replace(/-+/g, "-")
        .replace(/^-|-$/g, "")
        .slice(0, 80);
}

/**
 * Fetch ALL Slack channel names (public + private) the bot can see.
 * Uses cursor-based pagination to handle workspaces with >200 channels.
 * Returns a Set<string> of channel names for O(1) lookup.
 */
async function fetchExistingChannelNames(): Promise<Set<string>> {
    const names = new Set<string>();
    let cursor: string | undefined;

    do {
        const raw = await slack_service.listChannels(200, cursor);
        const page = JSON.parse(raw);
        if (!page.ok) throw new Error(`Slack listChannels error: ${page.error}`);

        for (const ch of (page.channels as any[])) {
            names.add(ch.name as string);
        }

        cursor = page.response_metadata?.next_cursor || undefined;
    } while (cursor);

    return names;
}

// ─── Routes ───────────────────────────────────────────────────────────────────

/**
 * POST /api/project
 * Create a new project with team members, git config, and metadata.
 *
 * Steps:
 *  1. Validate request body with Zod
 *  2. Create a new Slack channel derived from the project title
 *  3. Invite all `users` (by slackId) into the new channel
 *  4. Move successfully invited users from `pending` → `invited`
 *  5. Save the full project record to Redis cache (key: project:<channelId>)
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
        // ── 1. Slugify title and verify channel name is not already taken ──────
        const channelName = slugifyTitle(metadata.title);

        const existingNames = await fetchExistingChannelNames();
        if (existingNames.has(channelName)) {
            res.status(409).json({
                error: "Channel name already exists",
                channelName,
                suggestion: `${channelName}-${Date.now().toString(36)}`,
            });
            return;
        }

        // ── 2. Create Slack channel ────────────────────────────────────────────
        const createResult = JSON.parse(
            await slack_service.createChannel(channelName, true)
        );

        if (!createResult.ok) {
            res.status(502).json({
                error: "Failed to create Slack channel",
                detail: createResult.error,
            });
            return;
        }

        const slackChannelId: string = createResult.channel.id;
        const slackChannelName: string = createResult.channel.name;

        console.log(`[Project] ✅ Slack channel created: #${slackChannelName} (${slackChannelId})`);

        // ── 2. Invite all users into the channel ───────────────────────────────
        const userSlackIds = users.map((u) => u.slackId);
        const inviteResult = JSON.parse(
            await slack_service.addMembersToChannel(slackChannelId, userSlackIds)
        );

        const inviteErrors: string[] = [];
        if (!inviteResult.ok) {
            // Non-fatal: log the error but continue
            console.warn(`[Project] ⚠ Invite partial failure: ${inviteResult.error}`);
            inviteErrors.push(inviteResult.error);
        } else {
            console.log(`[Project] ✅ Invited ${userSlackIds.length} user(s) to #${slackChannelName}`);
        }

        // ── 3. Update invited list: merge pending → invited ────────────────────
        // Users that were in `pending` are now considered invited
        const nowInvited = [
            ...invited,
            ...pending.map((u) => ({ ...u })),
        ];

        // ── 4. Build the project record ────────────────────────────────────────
        const projectId = slackChannelId;
        const projectRecord = {
            id: projectId,
            slackChannelId,
            slackChannelName,
            metadata: {
                ...metadata,
                slackChannel: slackChannelId,
            },
            git: {
                repoName: git.repoName,
                user: git.user,
                org: git.org ?? null,
                branch: git.branch,
                private: git.private,
                // NOTE: token is intentionally excluded from the stored record
            },
            team: {
                users: users.map((u) => ({
                    slackId: u.slackId,
                    slackName: u.slackName,
                    name: u.name,
                    role: u.role,
                    skills: u.skills,
                    specializations: u.specializations,
                    experience: u.experience,
                    timezone: u.timezone,
                    availability: u.availability,
                    github: u.github,
                    email: u.email,
                })),
                invited: nowInvited.map((u) => ({
                    slackId: u.slackId,
                    slackName: u.slackName,
                    name: u.name,
                    role: u.role,
                })),
                pending: [], // all pending have been moved to invited
            },
            createdAt: new Date().toISOString(),
            inviteErrors,
        };

        // ── 5. Save project record to Redis (namespaced key) ──────────────────
        await redis_service.set(`project:${projectId}`, projectRecord);
        console.log(`[Project] ✅ Saved to Redis: project:${projectId}`);

        // ── 6. Store GitCredentials separately so the agent can load them ──────
        // Stored under "git:<channelId>" — token is kept here (not in project record)
        await redis_service.set(`git:${slackChannelId}`, {
            token: git.token,
            owner: git.org ?? git.user,
            repo:  git.repoName,
        });
        console.log(`[Project] ✅ Git credentials stored for channel: ${slackChannelId}`);

        // ── 7. Enqueue project initialization message for the agent ───────────
        // The runtime loop will dequeue this and run the agent with the init prompt.
        const teamSummary = projectRecord.team.users
            .map((u) => `• ${u.name ?? u.slackName} (<@${u.slackId}>) — role: ${u.role ?? "unspecified"}, skills: ${u.skills.join(", ") || "none"}, level: ${u.experience?.level ?? "unknown"}`)
            .join("\n");

        const initText =
            `[PROJECT INITIALIZATION]\n` +
            `A new project has just been created. Here are the details:\n\n` +
            `Project: ${metadata.title}\n` +
            `Description: ${metadata.description}\n` +
            `Priority: ${metadata.priority}\n` +
            `Status: ${metadata.status}\n` +
            `Repository: ${git.repoName} (owner: ${git.org ?? git.user})\n\n` +
            `Team members:\n${teamSummary}\n\n` +
            `Your tasks:\n` +
            `1. Send a warm welcome message to the channel introducing yourself as the project manager.\n` +
            `2. Briefly summarise the project goals and priorities.\n` +
            `3. Review the team members' skills and experience.\n` +
            `4. Based on the project description, identify the first set of tasks and assign them to the most suitable team members.\n` +
            `5. Ask the team if they have any questions before getting started.`;

        const initJob: SlackQueueMessage = {
            envelopeId: `project_init_${slackChannelId}_${Date.now()}`,
            eventType: "project_init",
            userId: "SYSTEM",
            channelId: slackChannelId,
            channelType: "channel",
            text: initText,
            ts: String(Date.now()),
            teamId: "SYSTEM",
            enqueuedAt: new Date().toISOString(),
            raw: {},
        };

        await redis_service.enqueue(CHANNELS.SLACK_QUEUE, initJob);
        console.log(`[Project] 🤖 Agent init job enqueued for channel: ${slackChannelId}`);

        res.status(201).json({
            message: "Project created successfully",
            project: projectRecord,
        });
    } catch (err: any) {
        console.error("[Project] ✘ Error creating project:", err);
        res.status(500).json({ error: err.message });
    }
});

/**
 * GET /api/project/available-name?title=<project title>
 *
 * Slugifies the given title, lists all existing Slack channels,
 * and returns whether the derived channel name is available.
 * Also returns the full list of existing channel names for reference.
 */
router.get("/available-name", async (req, res) => {
    const title = req.query.title as string | undefined;

    if (!title || title.trim() === "") {
        res.status(400).json({ error: "Query param 'title' is required" });
        return;
    }

    try {
        const channelName = slugifyTitle(title);
        const existingNames = await fetchExistingChannelNames();
        const available = !existingNames.has(channelName);

        res.json({
            title,
            channelName,
            available,
            ...(available
                ? {}
                : { suggestion: `${channelName}-${Date.now().toString(36)}` }),
            existingChannels: [...existingNames].sort(),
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

/**
 * GET /api/project/:channelId
 * Retrieve a project from Redis cache by its Slack channel ID.
 */
router.get("/:channelId", async (req, res) => {
    try {
        const projectId = req.params.channelId;
        // Look up by namespaced key
        const project = await redis_service.get(`project:${projectId}`);

        if (!project) {
            res.status(404).json({ error: "Project not found" });
            return;
        }

        res.json({ project });
    } catch (err: any) {
        res.status(500).json({ error: err.message });
    }
});

export default router;

// Made with Bob