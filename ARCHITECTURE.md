# M-ops — Architecture Documentation

> **M-ops** is an AI-powered DevOps assistant that lives inside Slack. It listens to messages in real time, reasons over them with a local LLM (Ollama), and takes actions on GitHub and Slack on behalf of the team. A Next.js dashboard provides a management UI for project setup and document ingestion.

---

## Table of Contents

1. [High-Level Overview](#1-high-level-overview)
2. [Repository Structure](#2-repository-structure)
3. [System Architecture Diagram](#3-system-architecture-diagram)
4. [Backend — API](#4-backend--api)
5. [Agent Subsystem](#5-agent-subsystem)
6. [Slack Subsystem](#6-slack-subsystem)
7. [GitHub Subsystem](#7-github-subsystem)
8. [Redis Service](#8-redis-service)
9. [Milvus Vector Store](#9-milvus-vector-store)
10. [Frontend — Web](#10-frontend--web)
11. [Infrastructure — Docker Compose](#11-infrastructure--docker-compose)
12. [Data Flow Walkthroughs](#12-data-flow-walkthroughs)
13. [Key Design Decisions](#13-key-design-decisions)
14. [Environment Variables](#14-environment-variables)
15. [API Reference](#15-api-reference)

---

## 1. High-Level Overview

```
┌──────────────────────────────────────────────────────────────────┐
│                        Slack Workspace                           │
│  Users send messages / @mention the bot in channels or DMs       │
└──────────────────────────┬───────────────────────────────────────┘
                           │  Socket Mode (WebSocket)
                           ▼
┌──────────────────────────────────────────────────────────────────┐
│                  M-ops API  (Node.js / Express :3000)            │
│                                                                  │
│  ┌─────────────┐  produce  ┌─────────┐  consume  ┌───────────┐  │
│  │SlackRawSocket│ ────────► │  Kafka  │ ─────────► │  Agent   │  │
│  │ (WS listener)│           │  Queue  │            │ Runtime  │  │
│  └─────────────┘           └─────────┘            └────┬──────┘  │
│                                                         │ tools   │
│                                              ┌──────────▼───────┐ │
│                                              │   DeepAgent      │ │
│                                              │  (LangGraph ReAct│ │
│                                              │   + Ollama LLM)  │ │
│                                              └──────────────────┘ │
└──────────────────────────────────────────────────────────────────┘
                           │  HTTP REST
                           ▼
┌──────────────────────────────────────────────────────────────────┐
│               Next.js Dashboard  (web/)                          │
│  Create Project · Ingest Docs · Search Docs · Slack Members      │
└──────────────────────────────────────────────────────────────────┘
```

**Core runtime loop:**

1. A Slack user sends a message or `@mentions` the bot.
2. [`SlackRawSocket`](api/src/services/slack/slack.events.new.ts:22) receives the event over a raw WebSocket, ACKs it within 3 s, filters bot messages, and produces a [`SlackQueueMessage`](api/src/types.ts:30) to the Kafka `slack_queue` topic.
3. [`AgentService.startRuntime()`](api/src/services/agent/agent.service.ts:104) subscribes to the Kafka topic, consumes messages, applies additional bot filtering, and invokes a `DeepAgent` (LangGraph ReAct agent backed by a local Ollama model).
4. The agent decides which tools to call (GitHub, Slack, document search) and uses the `slack_sendMessage` tool to post its reply back to the originating Slack channel/thread.

---

## 2. Repository Structure

```
M-ops/
├── api/                             # Node.js / Express backend
│   ├── docker-compose.yml           # Redis + Milvus stack
│   ├── package.json
│   └── src/
│       ├── index.ts                 # Bootstrap — wires services, starts server
│       ├── server.ts                # Express app + route mounting
│       ├── types.ts                 # Shared TypeScript interfaces
│       ├── config/
│       │   └── channels.config.ts  # Redis queue name constants
│       ├── middleware/
│       │   └── auth.middleware.ts  # JWT auth middleware
│       ├── routes/
│       │   ├── agent.route.ts      # POST /api/agent/{run,ingest,search}
│       │   ├── github.route.ts     # GET|POST /api/github/*
│       │   ├── project.route.ts    # POST|GET /api/project/*
│       │   └── slack.route.ts      # GET /api/slack/members/*
│       └── services/
│           ├── agent/
│           │   ├── agent.service.ts       # AgentService — runtime loop + cache
│           │   ├── agent.tools.service.ts # ToolService — LangChain tool definitions
│           │   ├── agent.prompts.ts       # System prompt factory
│           │   └── milvus.store.ts        # MilvusStore — BaseStore + doc ingestion
│           ├── github/
│           │   └── github.service.ts      # GitHubService — REST API wrapper
│           ├── redis/
│           │   └── redis.service.ts       # RedisService — cache + pub/sub + queue
│           └── slack/
│               └── slack.events.new.ts    # SlackRawSocket — WS + HTTP helpers
└── web/                             # Next.js 15 frontend dashboard
    ├── app/
    │   └── page.tsx                 # Tabbed dashboard shell
    ├── components/
    │   ├── CreateProject.tsx        # Project creation form
    │   ├── IngestDocument.tsx       # Document upload form
    │   ├── SearchDocuments.tsx      # Semantic search UI
    │   └── SlackMembers.tsx         # Workspace member browser
    ├── hooks/
    │   └── useDebounce.ts           # 600 ms debounce for search
    └── lib/
        └── api.ts                   # Typed fetch wrappers
```

---

## 3. System Architecture Diagram

```
                   ┌──────────────────────────────────────────────┐
                   │             EXTERNAL SERVICES                 │
                   │  ┌──────────────┐    ┌────────────────────┐  │
                   │  │  Slack API   │    │    GitHub API      │  │
                   │  │ (Socket Mode │    │  api.github.com    │  │
                   │  │  + Web API)  │    └────────────────────┘  │
                   │  └──────┬───────┘              ▲             │
                   └─────────│────────────────────── │────────────┘
                             │ WebSocket             │ HTTPS
              ┌──────────────▼───────────────────────│────────────┐
              │           API SERVER (port 3000)      │            │
              │                                       │            │
              │  ┌──────────────────────────────────────────────┐ │
              │  │             index.ts (bootstrap)             │ │
              │  │  redis_service · slack_service · git_service │ │
              │  │  agent_service (owns store + toolService)    │ │
              │  └──────────────────────────────────────────────┘ │
              │                                                    │
              │  ┌─────────────────┐  ┌───────────────────────┐   │
              │  │  Express Routes │  │  Background Services  │   │
              │  │  /api/agent     │  │  SlackRawSocket        │   │
              │  │  /api/project   │  │  ├─ WS listener        │   │
              │  │  /api/github    │  │  ├─ ACK + dedup        │   │
              │  │  /api/slack     │  │  └─ enqueue → Redis    │   │
              │  └─────────────────┘  │                        │   │
              │                       │  AgentService.runtime  │   │
              │                       │  ├─ BLPOP slack_queue  │   │
              │                       │  ├─ agent cache        │   │
              │                       │  ├─ DeepAgent.invoke() │   │
              │                       │  └─ sendMessage→Slack  │   │
              │                       └───────────────────────┘   │
              │                                                    │
              │  ┌──────────────────────────────────────────────┐ │
              │  │                 Data Layer                   │ │
              │  │  ┌───────────┐        ┌────────────────────┐ │ │
              │  │  │   Redis   │        │      Milvus        │ │ │
              │  │  │slack_queue│        │ <col> agent KV     │ │ │
              │  │  │project:<> │        │ <col>_docs RAG     │ │ │
              │  │  │git:<>     │        │ (768-dim COSINE)   │ │ │
              │  │  └───────────┘        └────────────────────┘ │ │
              │  └──────────────────────────────────────────────┘ │
              └────────────────────────────────────────────────────┘
                             │ HTTP REST
              ┌──────────────▼────────────────────────────────────┐
              │          Next.js Dashboard (web/)                  │
              │  Create Project · Ingest · Search · Members        │
              └───────────────────────────────────────────────────┘
```

---

## 4. Backend — API

### Entry Point — [`api/src/index.ts`](api/src/index.ts)

Single composition root. All singleton service instances are created and exported here.

```
index.ts
  ├─ new RedisService()           → redis_service (exported)
  ├─ new SlackRawSocket()         → slack_service (exported)
  ├─ new GitHubService()          → git_service   (exported)
  └─ new AgentService(redis, git) → agent_service (exported)
        └─ internally creates:
              MilvusStore         (shared with ToolService)
              ToolService(redis, git, slack, store)
              SlackRawSocket      (for sending replies)
```

**Startup sequence:**

| Step | Action |
|------|--------|
| 1 | Express server binds to port `3000` |
| 2 | `redis_service.connect()` — opens two Redis connections |
| 3 | `slack_service.setRedis(redis_service)` — wires Redis into Slack listener |
| 4 | `slack_service.start()` — opens WebSocket to Slack Socket Mode |
| 5 | `agent_service.startRuntime()` — starts BLPOP loop (non-awaited background task) |

### Express Server — [`api/src/server.ts`](api/src/server.ts)

```
Express App
├── CORS (origin: *)
├── express.json()
├── /api/github   → github.route.ts
├── /api/agent    → agent.route.ts
├── /api/project  → project.route.ts
└── /api/slack    → slack.route.ts
```

### Routes

**[`/api/agent`](api/src/routes/agent.route.ts)**

| Method | Path | Description |
|--------|------|-------------|
| `POST` | `/api/agent/run` | Invoke agent with a prompt for a channel, return response |
| `POST` | `/api/agent/ingest` | Chunk + embed a document, store in Milvus |
| `POST` | `/api/agent/search` | Semantic search over ingested documents |

**[`/api/project`](api/src/routes/project.route.ts)**

| Method | Path | Description |
|--------|------|-------------|
| `POST` | `/api/project` | Create project: Slack channel + invite users + store credentials |
| `GET` | `/api/project/available-name?title=` | Check channel name availability |
| `GET` | `/api/project/workspace-members` | List all non-bot workspace members |
| `GET` | `/api/project/:channelId` | Retrieve project record from Redis |

**[`/api/github`](api/src/routes/github.route.ts)** — credentials from headers (`x-github-token`, `x-github-owner`, `x-github-repo`) or env vars

| Method | Path | Description |
|--------|------|-------------|
| `GET` | `/api/github/pull-requests?state=` | List PRs |
| `GET` | `/api/github/issues?state=` | List issues |
| `POST` | `/api/github/issues` | Create an issue |
| `GET` | `/api/github/commits?branch=` | List commits |
| `GET` | `/api/github/repo` | Repository metadata |

**[`/api/slack`](api/src/routes/slack.route.ts)**

| Method | Path | Description |
|--------|------|-------------|
| `GET` | `/api/slack/members/workspace` | All workspace members |
| `GET` | `/api/slack/members/channel/:channelId` | Members of a specific channel |

---

## 5. Agent Subsystem

### `AgentService` — [`agent.service.ts`](api/src/services/agent/agent.service.ts)

Central orchestrator for all agent activity.

**Agent cache** — `Map<channelId, DeepAgent>`: agents are reused across messages for the same channel. Invalidated via [`invalidateAgentCache(channelId)`](api/src/services/agent/agent.service.ts:61) when project credentials change.

**[`buildAgent(channel)`](api/src/services/agent/agent.service.ts:46)**: loads 11 tools from `ToolService`, creates a `DeepAgent` with the Ollama model, system prompt, and shared Milvus store.

**[`runAgent(channel, prompt)`](api/src/services/agent/agent.service.ts:72)**: HTTP-facing method — builds agent on-the-fly, invokes it, returns string response.

**[`startRuntime()`](api/src/services/agent/agent.service.ts:111)** — the main background loop:

```
while (true):
  job = redis.dequeue("slack_queue", 5s timeout)
  if !job → continue

  filter: message | app_mention only
  skip: empty text

  agent = agentCache.get(channelId) or buildAgent(channelId)
  result = agent.invoke({ messages: [{ role:"user", content: "[channel]\n<text>" }] })
  replyContent = result.messages[last].content

  slackSocket.sendMessage(channelId, replyContent, threadTs)
  // on error → send user-facing error message to Slack
```

### `ToolService` — [`agent.tools.service.ts`](api/src/services/agent/agent.tools.service.ts)

Builds LangChain `tool()` objects scoped to a Slack channel. All tools use Zod schemas for input validation.

**[`LoadTools(channel)`](api/src/services/agent/agent.tools.service.ts:36)**:
1. Reads `git:<channelId>` from Redis → per-channel GitHub credentials
2. Falls back to environment variables
3. Returns 11 tools total

**GitHub Tools** (5, credential-scoped):

| Tool | Description |
|------|-------------|
| `createIssue` | Create a GitHub issue |
| `listPullRequests` | List PRs by state |
| `listIssues` | List issues by state |
| `listCommits` | List commits for a branch |
| `getRepoInfo` | Repository metadata |

**Slack Tools** (5, channel-scoped):

| Tool | Description |
|------|-------------|
| `slack_listChannels` | List all accessible channels |
| `slack_addMembers` | Invite users to the current channel |
| `slack_readHistory` | Read recent message history |
| `slack_sendMessage` | Send a message (supports threading) |
| `slack_createChannel` | Create a new Slack channel |

**Document Search Tool** (1):

| Tool | Description |
|------|-------------|
| `searchDocuments` | Semantic search over ingested project docs for this channel |

### `DeepAgentPrompt` — [`agent.prompts.ts`](api/src/services/agent/agent.prompts.ts)

[`DeepAgentPrompt(channel, project?)`](api/src/services/agent/agent.prompts.ts:1) generates the system prompt. Key guidelines:
- Always search project documents first before answering from memory
- Use `createIssue` for bug reports, feature requests, task tracking
- Format responses for Slack (bold, bullet points)
- Be concise and actionable

---

## 6. Slack Subsystem

**File:** [`api/src/services/slack/slack.events.new.ts`](api/src/services/slack/slack.events.new.ts)

[`SlackRawSocket`](api/src/services/slack/slack.events.new.ts:21) handles both real-time event ingestion and all Slack HTTP API calls.

### Socket Mode (WebSocket)

```
start()
  ├─ apps.connections.open → get WSS URL
  └─ new WebSocket(url, { autoPong: true })
       ├─ on("open")    → reset reconnect delay to 1s
       ├─ on("message") → handleFrame()
       ├─ on("close")   → scheduleReconnect()
       └─ on("error")   → log only (close fires after)
```

**Frame handling** ([`handleFrame()`](api/src/services/slack/slack.events.new.ts:125)):

| Frame Type | Action |
|------------|--------|
| `hello` | Log connection |
| `disconnect` | Close WebSocket → triggers reconnect |
| `ping` | Send `pong` response |
| `events_api` / `interactive` / `slash_commands` | Dedup → ACK → `processEvent()` async |

**Deduplication**: Rolling window of last 500 envelope IDs (`Set` + `Array`). Duplicates are ACKed but not processed.

**Auto-reconnect**: Exponential back-off 1 s → 2 s → 4 s … capped at 30 s.

**Event processing** ([`processEvent()`](api/src/services/slack/slack.events.new.ts:205)):

| Inner Event | Action |
|-------------|--------|
| `message` | Skip subtypes/bots → enqueue to `slack_queue` |
| `app_mention` | Strip `<@USERID>` tag → enqueue to `slack_queue` |
| `member_joined_channel` / `member_left_channel` / `channel_created` / `app_home_opened` | Log only |

### Slack HTTP API Methods

| Method | Endpoint | Description |
|--------|----------|-------------|
| [`sendMessage()`](api/src/services/slack/slack.events.new.ts:337) | `chat.postMessage` | Send message (optional thread) |
| [`getChannelHistory()`](api/src/services/slack/slack.events.new.ts:352) | `conversations.history` | Fetch recent messages |
| [`listChannels()`](api/src/services/slack/slack.events.new.ts:365) | `conversations.list` | List public + private channels |
| [`createChannel()`](api/src/services/slack/slack.events.new.ts:382) | `conversations.create` | Create a new channel |
| [`addMembersToChannel()`](api/src/services/slack/slack.events.new.ts:393) | `conversations.invite` | Invite users |
| [`getChannelMembers()`](api/src/services/slack/slack.events.new.ts:408) | `conversations.members` | Paginated member list |
| [`getWorkspaceMembers()`](api/src/services/slack/slack.events.new.ts:441) | `users.list` | Paginated workspace member list |

---

## 7. GitHub Subsystem

**File:** [`api/src/services/github/github.service.ts`](api/src/services/github/github.service.ts)

[`GitHubService`](api/src/services/github/github.service.ts:8) is a stateless wrapper around the GitHub REST API v3. All methods accept a [`Credentials`](api/src/types.ts:1) object (`{ token, owner, repo }`).

| Method | Endpoint | Description |
|--------|----------|-------------|
| [`listPullRequests()`](api/src/services/github/github.service.ts:19) | `GET /repos/{owner}/{repo}/pulls` | List PRs by state |
| [`createIssue()`](api/src/services/github/github.service.ts:30) | `POST /repos/{owner}/{repo}/issues` | Create issue |
| [`listIssues()`](api/src/services/github/github.service.ts:40) | `GET /repos/{owner}/{repo}/issues` | List issues by state |
| [`listCommits()`](api/src/services/github/github.service.ts:51) | `GET /repos/{owner}/{repo}/commits` | List commits for branch |
| [`getRepoInfo()`](api/src/services/github/github.service.ts:62) | `GET /repos/{owner}/{repo}` | Repository metadata |

---

## 8. Redis Service

**File:** [`api/src/services/redis/redis.service.ts`](api/src/services/redis/redis.service.ts)

[`RedisService`](api/src/services/redis/redis.service.ts:11) maintains **two separate Redis connections** (`client` for R/W/queue, `subscriber` for pub/sub — required by the Redis protocol).

**Cache:**
```typescript
set(key, value, ttlSeconds?)  // JSON-serialised, optional TTL
get<T>(key)                   // Returns T | null
del(...keys)
exists(key)
```

**Pub/Sub:**
```typescript
publish(channel, message)
subscribe(channels, handler)
unsubscribe(...channels)
```

**Queue (Redis List):**
```typescript
enqueue(queue, job)           // RPUSH — push to tail
dequeue<T>(queue, timeout)    // BLPOP — blocking pop from head
queueLength(queue)            // LLEN
```

**Redis key schema:**

| Key | Type | Content |
|-----|------|---------|
| `slack_queue` | List | [`SlackQueueMessage`](api/src/types.ts:30) JSON objects |
| `project:<channelId>` | String | Full project record JSON |
| `git:<channelId>` | String | [`GitCredentials`](api/src/types.ts:8) `{ token, owner, repo }` |

---

## 9. Milvus Vector Store

**File:** [`api/src/services/agent/milvus.store.ts`](api/src/services/agent/milvus.store.ts)

[`MilvusStore`](api/src/services/agent/milvus.store.ts:44) extends LangGraph's `BaseStore` and manages two Milvus collections:

### Collection 1 — Agent KV Store (`MILVUS_COLLECTION`)

Used by LangGraph for agent memory/checkpointing. Vectors are zero-filled (4-dim) — no semantic search needed.

| Field | Type | Notes |
|-------|------|-------|
| `id` | VarChar(512) | `namespace/key` primary key |
| `ns` | VarChar(1024) | Namespace string |
| `item_key` | VarChar(512) | Key within namespace |
| `payload` | VarChar(65535) | JSON-serialised value |
| `created_at` / `updated_at` | VarChar(64) | ISO-8601 timestamps |
| `vec` | FloatVector(4) | Zero vector (placeholder) |

### Collection 2 — Document Store (`MILVUS_COLLECTION_docs`)

Stores chunked, embedded project documents for RAG.

| Field | Type | Notes |
|-------|------|-------|
| `id` | VarChar(512) | `<docId>/<chunkIdx>` |
| `doc_id` | VarChar(128) | UUID of parent document |
| `channel_id` | VarChar(128) | Slack channel scope |
| `filename` | VarChar(512) | Original filename |
| `chunk_idx` | Int32 | Zero-based chunk index |
| `text` | VarChar(65535) | Raw chunk text |
| `ingested_at` | VarChar(64) | ISO-8601 timestamp |
| `vec` | FloatVector(768) | `nomic-embed-text` embedding |

**Chunking:** 2000 chars, 200 overlap · **Index:** IVF_FLAT, nlist=128, COSINE metric

**Ingestion pipeline:**
```
ingestDocument(text, filename, channelId)
  ├─ chunkText(text, 2000, 200) → chunks[]
  ├─ OllamaEmbeddings.embedDocuments(chunks) → vectors[] (768-dim)
  └─ client.insert(DOC_COLLECTION, rows) → returns docId (UUID)
```

**Search pipeline:**
```
searchDocuments(query, channelId?, topK=5)
  ├─ OllamaEmbeddings.embedDocuments([query]) → queryVec
  └─ client.search(DOC_COLLECTION, queryVec, filter: channel_id==channelId)
       → [{ docId, filename, chunkIdx, text, score }]
```

---

## 10. Frontend — Web

**Stack:** Next.js 15, App Router, TypeScript, Tailwind CSS

[`web/app/page.tsx`](web/app/page.tsx) — Single-page tabbed dashboard:

| Tab | Component | Purpose |
|-----|-----------|---------|
| 🚀 Create Project | [`CreateProject`](web/components/CreateProject.tsx) | Create project, Slack channel, invite team, store GitHub creds |
| 📄 Ingest Document | [`IngestDocument`](web/components/IngestDocument.tsx) | Upload text/markdown for RAG |
| 🔍 Search Docs | [`SearchDocuments`](web/components/SearchDocuments.tsx) | Semantic search with 600 ms debounce |
| 👥 Slack Members | [`SlackMembers`](web/components/SlackMembers.tsx) | Browse workspace and channel members |

**API client** — [`web/lib/api.ts`](web/lib/api.ts):

```typescript
projectApi.checkName(title)                        // GET /api/project/available-name
projectApi.create(input)                           // POST /api/project
projectApi.get(channelId)                          // GET /api/project/:channelId
projectApi.workspaceMembers()                      // GET /api/project/workspace-members

slackApi.workspaceMembers()                        // GET /api/slack/members/workspace
slackApi.channelMembers(channelId)                 // GET /api/slack/members/channel/:id

agentApi.ingest(channelId, filename, content)      // POST /api/agent/ingest
agentApi.search(query, channelId?, topK)           // POST /api/agent/search
```

Base URL: `NEXT_PUBLIC_API_URL` (default `http://localhost:3000`).

---

## 11. Infrastructure — Docker Compose

**File:** [`api/docker-compose.yml`](api/docker-compose.yml)

```
docker-compose up
  ├─ redis   (redis:7-alpine)         → :6379
  ├─ etcd    (coreos/etcd:v3.5.5)     → internal  (Milvus metadata store)
  ├─ minio   (minio:2023-03-13)       → :9001     (Milvus object storage)
  └─ milvus  (milvusdb/milvus:v2.4.0) → :19530 (gRPC), :9091 (health)
       depends_on: etcd (healthy), minio (healthy)
```

Milvus requires both etcd (cluster metadata) and MinIO (segment data) to be healthy before it starts.

---

## 12. Data Flow Walkthroughs

### 12.1 Slack Message → Agent Reply

```
User types in Slack
  └─► Slack Platform sends event over Socket Mode WebSocket
        └─► SlackRawSocket.handleFrame()
              ├─ dedup check (seenEnvelopes Set, rolling 500)
              ├─ ACK sent immediately (Slack requires < 3 s)
              └─ processEvent() async
                    ├─ inner type: "message" or "app_mention"
                    ├─ strip bot mention tag (app_mention only)
                    └─ redis.enqueue("slack_queue", SlackQueueMessage)
                          └─► AgentService.startRuntime() [background]
                                ├─ redis.dequeue("slack_queue", 5s)
                                ├─ agentCache.get(channelId) or buildAgent()
                                │     └─ ToolService.LoadTools(channelId)
                                │           ├─ redis.get("git:<channelId>")
                                │           ├─ 5 GitHub tools
                                │           ├─ 5 Slack tools
                                │           └─ 1 searchDocuments tool
                                ├─ agent.invoke({ messages: [...] })
                                │     └─ DeepAgent (LangGraph ReAct + Ollama)
                                │           └─ may call tools iteratively
                                └─ slackSocket.sendMessage(channelId, reply, threadTs)
```

### 12.2 Project Creation

```
Dashboard POST /api/project
  └─► project.route.ts
        ├─ Zod validation (CreateProjectSchema)
        ├─ slugifyTitle(title) → channelName
        ├─ fetchExistingChannelNames() → conflict check
        ├─ slack_service.createChannel(channelName, private=true)
        ├─ slack_service.addMembersToChannel(channelId, userSlackIds)
        ├─ redis_service.set("project:<channelId>", projectRecord)
        ├─ redis_service.set("git:<channelId>", { token, owner, repo })
        └─ agent_service.invalidateAgentCache(channelId)
              └─ next message rebuilds agent with new credentials
```

### 12.3 Document Ingestion & Search

```
── INGESTION ──────────────────────────────────────────────────────
Dashboard POST /api/agent/ingest
  └─► MilvusStore.ingestDocument(text, filename, channelId)
        ├─ chunkText(2000 chars, 200 overlap) → chunks[]
        ├─ OllamaEmbeddings.embedDocuments(chunks) → vectors[]
        └─ client.insert(DOC_COLLECTION, rows) → docId (UUID)

── SEARCH (agent tool) ────────────────────────────────────────────
Agent calls searchDocuments tool
  └─► MilvusStore.searchDocuments(query, channelId, topK=5)
        ├─ OllamaEmbeddings.embedDocuments([query]) → queryVec
        └─ client.search(DOC_COLLECTION, filter: channel_id==channelId)
             → [{ docId, filename, chunkIdx, text, score }]
```

---

## 13. Key Design Decisions

| Decision | Rationale |
|----------|-----------|
| **Redis queue decoupling** | Slack ACK (< 3 s) is never blocked by LLM inference. Queue provides natural back-pressure. |
| **Per-channel agent cache** | Avoids rebuilding agent (tool loading + Redis reads) on every message. Invalidated on credential change. |
| **Shared `MilvusStore` instance** | Single Milvus connection shared between `AgentService` and `ToolService` — avoids duplicate connections. |
| **Credential isolation per channel** | `git:<channelId>` in Redis allows each Slack channel to link to a different GitHub repo. |
| **Raw WebSocket over `@slack/socket-mode` SDK** | Full control over reconnect back-off, rolling deduplication window, and application-level ping/pong. |
| **Two Milvus collections** | Agent KV store (zero vectors, FLAT/L2) and document RAG store (768-dim, IVF_FLAT/COSINE) have different access patterns and index requirements. |
| **Local LLM (Ollama)** | No external API costs, full data privacy, all inference on-premises. |

---

## 14. Environment Variables

| Variable | Used By | Description |
|----------|---------|-------------|
| `SLACK_APP_TOKEN` | SlackRawSocket | App-level token for Socket Mode (`xapp-...`) |
| `SLACK_BOT_TOKEN` | SlackRawSocket | Bot OAuth token for Web API (`xoxb-...`) |
| `REDIS_URL` | RedisService | Connection URL (default: `redis://localhost:6379`) |
| `OLLAMA_MODEL` | AgentService | Model name (e.g. `llama3`, `mistral`) |
| `OLLAMA_BASE_URL` | AgentService, MilvusStore | Server URL (default: `http://localhost:11434`) |
| `MILVUS_ADDRESS` | MilvusStore | gRPC address (e.g. `localhost:19530`) |
| `MILVUS_COLLECTION` | MilvusStore | Base collection name |
| `MILVUS_USERNAME` | MilvusStore | Auth username (optional) |
| `MILVUS_PASSWORD` | MilvusStore | Auth password (optional) |
| `GITHUB_TOKEN` | GitHubService | Default PAT (fallback when no per-channel cred) |
| `GITHUB_OWNER` | GitHubService | Default owner/org (fallback) |
| `GITHUB_REPO` | GitHubService | Default repo name (fallback) |
| `NEXT_PUBLIC_API_URL` | Web (Next.js) | API base URL (default: `http://localhost:3000`) |

---

## 15. API Reference

### `POST /api/project`

Create a project — creates a private Slack channel, invites team, stores GitHub credentials.

**Request:**
```json
{
  "users": [{ "slackId": "U123", "slackName": "alice", "role": "Engineer" }],
  "invited": [], "pending": [],
  "metadata": { "title": "My Project", "description": "...", "priority": "high", "status": "active" },
  "git": { "token": "ghp_...", "repoName": "my-repo", "user": "alice", "org": "my-org" }
}
```

**Response `201`:** `{ message, project: { id, slackChannelId, slackChannelName, metadata, git, team, createdAt, inviteErrors } }`

---

### `POST /api/agent/run`

Invoke the agent via HTTP (bypasses Slack queue).

**Request:** `{ "slackChannel": "C0AHB41FU79", "userPrompt": "List open PRs" }`

**Response `200`:** `{ message, slackChannel, userPrompt, result: "<agent reply>" }`

---

### `POST /api/agent/ingest`

Ingest a document into Milvus.

**Request:** `{ "channelId": "C0AHB41FU79", "filename": "README.md", "content": "..." }`

**Response `200`:** `{ docId, filename, channelId, message }`

---

### `POST /api/agent/search`

Semantic search over ingested documents.

**Request:** `{ "query": "how does auth work?", "channelId": "C0AHB41FU79", "topK": 5 }`

**Response `200`:** `{ results: [{ docId, filename, chunkIdx, text, score }] }`

---

### `GET /api/github/pull-requests?state=open`

**Headers:** `x-github-token`, `x-github-owner`, `x-github-repo`

**Response `200`:** `{ count, pullRequests: [...] }`

---

### `GET /api/slack/members/workspace`

**Response `200`:** `{ members: [...] }`

---

### `GET /api/slack/members/channel/:channelId`

**Response `200`:** `{ members: ["U123", "U456"] }`