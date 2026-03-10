import { Router } from "express";
import { z } from "zod";
import mongoose from "mongoose";
import { slack_service, kafka_service } from "../config.js";
import { Channel, User, GitCredentials } from "../db/mongo.js";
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

        // ── 5. Create/update User documents in MongoDB ─────────────────────────
        // We need to store ObjectIds, not slackIds, so first ensure all users exist
        const userObjectIds: mongoose.Types.ObjectId[] = [];
        const invitedObjectIds: mongoose.Types.ObjectId[] = [];
        const enrichedUsers: typeof users = [];

        // Process main users - fetch existing data first, then merge with new data
        for (const u of users) {
            // First, try to find existing user to preserve their profile data
            const existingUser = await User.findOne({ slackId: u.slackId });
            
            // Merge: keep existing profile data, only update what's provided
            const userDoc = await User.findOneAndUpdate(
                { slackId: u.slackId },
                {
                    slackId: u.slackId,
                    slackName: u.slackName,
                    // Only update these fields if they're provided, otherwise keep existing
                    ...(u.name && { name: u.name }),
                    ...(u.email && { email: u.email }),
                    ...(u.role && { role: u.role }),
                    ...(u.skills && u.skills.length > 0 && { skills: u.skills }),
                    ...(u.specializations && u.specializations.length > 0 && { specializations: u.specializations }),
                    ...(u.experience && { experience: u.experience }),
                    ...(u.timezone && { timezone: u.timezone }),
                    ...(u.availability && { availability: u.availability }),
                    ...(u.github && { github: u.github }),
                    ...(u.metadata && { metadata: u.metadata }),
                },
                { upsert: true, returnDocument: 'after' }
            );
            
            userObjectIds.push(userDoc._id);
            
            // Store enriched user data for the team summary
            enrichedUsers.push({
                slackId: userDoc.slackId,
                slackName: userDoc.slackName,
                name: userDoc.name ?? undefined,
                email: userDoc.email ?? undefined,
                role: userDoc.role ?? undefined,
                skills: userDoc.skills || [],
                specializations: userDoc.specializations || [],
                experience: userDoc.experience ? {
                    years: userDoc.experience.years ?? undefined,
                    level: userDoc.experience.level ?? undefined,
                    summary: userDoc.experience.summary ?? undefined,
                } : undefined,
                timezone: userDoc.timezone ?? undefined,
                availability: userDoc.availability ?? undefined,
                github: userDoc.github ?? undefined,
                metadata: userDoc.metadata ? Object.fromEntries(userDoc.metadata) : undefined,
            });
        }

        // Process invited users
        for (const u of nowInvited) {
            const userDoc = await User.findOneAndUpdate(
                { slackId: u.slackId },
                {
                    slackId: u.slackId,
                    slackName: u.slackName,
                    ...(u.name && { name: u.name }),
                    ...(u.role && { role: u.role }),
                },
                { upsert: true, returnDocument: 'after' }
            );
            invitedObjectIds.push(userDoc._id);
        }

        console.log(`[Project] ✅ Created/updated ${userObjectIds.length} user documents`);

        // ── 6. Save project record to MongoDB ──────────────────────────────────
        const channelDoc = new Channel({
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
            },
            team: {
                users: userObjectIds,
                invited: invitedObjectIds,
                pending: [],
            },
            inviteErrors,
        });
        
        await channelDoc.save();
        console.log(`[Project] ✅ Saved to MongoDB: ${slackChannelId}`);

        // ── 7. Store GitCredentials separately in MongoDB ──────────────────────
        const gitCreds = new GitCredentials({
            channelId: slackChannelId,
            token: git.token,
            owner: git.org ?? git.user,
            repo: git.repoName,
        });
        
        await gitCreds.save();
        console.log(`[Project] ✅ Git credentials stored for channel: ${slackChannelId}`);

        // ── 8. Enqueue project initialization message for the agent ───────────
        // The runtime loop will dequeue this and run the agent with the init prompt.
        // Use enriched user data (from MongoDB) instead of the original request data
        const teamSummary = enrichedUsers
            .map((u) => `• ${u.name ?? u.slackName} (<@${u.slackId}>) — role: ${u.role ?? "unspecified"}, skills: ${(u.skills || []).join(", ") || "none"}, level: ${u.experience?.level ?? "unknown"}`)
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

        await kafka_service.sendMessage(CHANNELS.SLACK_QUEUE, initJob, true);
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
        const channelId = req.params.channelId;
        
        // Look up project in MongoDB
        const channel = await Channel.findOne({ slackChannelId: channelId })
            .populate('team.users')
            .populate('team.invited')
            .populate('team.pending');

        if (!channel) {
            res.status(404).json({ error: "Project not found" });
            return;
        }

        // Format response to match expected structure
        const project = {
            id: channel.slackChannelId,
            slackChannelId: channel.slackChannelId,
            slackChannelName: channel.slackChannelName,
            metadata: channel.metadata,
            git: channel.git,
            team: channel.team,
            createdAt: channel.createdAt,
            inviteErrors: channel.inviteErrors,
        };

        res.json({ project });
    } catch (err: any) {
        res.status(500).json({ error: err.message });
    }
});

export default router;

