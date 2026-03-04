const BASE = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3000";

// ─── Types ────────────────────────────────────────────────────────────────────

export interface WorkspaceMember {
  slackId: string;
  slackName: string;
  displayName: string;
  realName: string;
  email?: string;
  title?: string;
  timezone?: string;
  isAdmin: boolean;
  isOwner: boolean;
  avatar?: string;
}

export interface SlackChannel {
  id: string;
  name: string;
  is_private: boolean;
  num_members: number;
}

export interface ChannelMembersResponse {
  ok: boolean;
  members: string[];
  response_metadata: { next_cursor: string };
}

export interface NameCheckResponse {
  title: string;
  channelName: string;
  available: boolean;
  suggestion?: string;
  existingChannels: string[];
}

export interface UserInput {
  slackId: string;
  slackName: string;
  name?: string;
  email?: string;
  role?: string;
  skills?: string[];
  specializations?: string[];
  experience?: {
    years?: number;
    level?: "junior" | "mid" | "senior" | "lead" | "principal";
    summary?: string;
  };
  timezone?: string;
  availability?: "full-time" | "part-time" | "contract" | "unavailable";
  github?: string;
}

export interface CreateProjectInput {
  users: UserInput[];
  invited?: UserInput[];
  pending?: UserInput[];
  metadata: {
    title: string;
    description: string;
    tags?: string[];
    priority?: "low" | "medium" | "high" | "critical";
    status?: "planning" | "active" | "paused" | "completed" | "archived";
    startDate?: string;
    endDate?: string;
  };
  git: {
    token: string;
    repoName: string;
    user: string;
    org?: string;
    branch?: string;
    private?: boolean;
  };
}

export interface ProjectRecord {
  id: string;
  slackChannelId: string;
  slackChannelName: string;
  metadata: Record<string, unknown>;
  git: Record<string, unknown>;
  team: {
    users: UserInput[];
    invited: UserInput[];
    pending: UserInput[];
  };
  createdAt: string;
  inviteErrors: string[];
}

export interface IngestResponse {
  docId: string;
  filename: string;
  channelId: string;
  message: string;
}

export interface SearchResult {
  docId: string;
  filename: string;
  chunkIdx: number;
  text: string;
  score: number;
}

// ─── API helpers ──────────────────────────────────────────────────────────────

async function get<T>(path: string): Promise<T> {
  const res = await fetch(`${BASE}${path}`);
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error(err.error ?? res.statusText);
  }
  return res.json() as Promise<T>;
}

async function post<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error(err.error ?? res.statusText);
  }
  return res.json() as Promise<T>;
}

// ─── Project ──────────────────────────────────────────────────────────────────

export const projectApi = {
  /** Check if a project title's derived channel name is available */
  checkName: (title: string) =>
    get<NameCheckResponse>(`/api/project/available-name?title=${encodeURIComponent(title)}`),

  /** Create a new project */
  create: (input: CreateProjectInput) =>
    post<{ message: string; project: ProjectRecord }>("/api/project", input),

  /** Get a project by Slack channel ID */
  get: (channelId: string) =>
    get<{ project: ProjectRecord }>(`/api/project/${channelId}`),

  /** List all workspace members (filtered: no bots) */
  workspaceMembers: () =>
    get<{ count: number; members: WorkspaceMember[] }>("/api/project/workspace-members"),
};

// ─── Slack ────────────────────────────────────────────────────────────────────

export const slackApi = {
  /** List all channels the bot has access to */
  channels: () =>
    get<{ channels: SlackChannel[] }>("/api/slack/channels"),

  /** List all workspace members */
  workspaceMembers: () =>
    get<{ ok: boolean; members: unknown[] }>("/api/slack/members/workspace"),

  /** List members in a specific channel */
  channelMembers: (channelId: string) =>
    get<{ members: string[] }>(`/api/slack/members/channel/${channelId}`),
};

// ─── Agent / Documents ────────────────────────────────────────────────────────

export const agentApi = {
  /** Ingest a document into Milvus for a channel */
  ingest: (channelId: string, filename: string, content: string) =>
    post<IngestResponse>("/api/agent/ingest", { channelId, filename, content }),

  /** Semantic search over ingested documents */
  search: (query: string, channelId?: string, topK = 5) =>
    post<{ results: SearchResult[] }>("/api/agent/search", { query, channelId, topK }),
};

// ─── User ─────────────────────────────────────────────────────────────────────

export interface SignupInput {
  slackId: string;
  slackName: string;
  name?: string;
  email?: string;
  role?: string;
  skills?: string[];
  specializations?: string[];
  experience?: {
    years?: number;
    level?: "junior" | "mid" | "senior" | "lead" | "principal";
    summary?: string;
  };
  timezone?: string;
  availability?: "full-time" | "part-time" | "contract" | "unavailable";
  github?: string;
  metadata?: Record<string, unknown>;
}

export interface User extends SignupInput {
  _id: string;
  createdAt: string;
  updatedAt: string;
}

export const userApi = {
  /** Request OTP for signup */
  requestOTP: (slackId: string) =>
    post<{ message: string; expiresIn: string }>("/api/user/request-otp", { slackId }),

  /** Verify OTP code */
  verifyOTP: (slackId: string, otp: string) =>
    post<{ message: string; verified: boolean }>("/api/user/verify-otp", { slackId, otp }),

  /** Complete signup (requires verified OTP) */
  signup: (input: SignupInput) =>
    post<{ message: string; user: User }>("/api/user/signup", input),

  /** Get user by Slack ID */
  get: (slackId: string) =>
    get<{ user: User }>(`/api/user/${slackId}`),

  /** Update user profile */
  update: (slackId: string, input: Partial<SignupInput>) =>
    post<{ message: string; user: User }>(`/api/user/${slackId}`, input),
};

//
