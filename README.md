# M-ops 🤖

> **M-ops** is an AI-powered DevOps assistant that lives inside Slack. It listens to messages in real time, reasons over them with a local LLM (Ollama), and takes actions on GitHub and Slack on behalf of your team. A Next.js dashboard provides a management UI for project setup and document ingestion.

---

## ✨ Features

- **Slack-native AI agent** — mention the bot or send a message in any project channel; it responds intelligently using a LangGraph ReAct agent
- **GitHub integration** — list PRs, issues, commits, repo info, and create issues directly from Slack
- **RAG document search** — ingest project docs (text/markdown) into Milvus; the agent searches them before answering
- **Per-project credential isolation** — each Slack channel links to its own GitHub repo and credentials
- **Local LLM (Ollama)** — no external API costs, full data privacy, all inference on-premises
- **Next.js dashboard** — create projects, ingest documents, search docs, and browse Slack members

---

## 🏗️ Architecture Overview

```
┌──────────────────────────────────────────────────────────────────┐
│                        Slack Workspace                           │
│  Users send messages / @mention the bot in channels or DMs       │
└──────────────────────┬───────────────────────────────────────────┘
                       │  Socket Mode (WebSocket)
                       ▼
┌──────────────────────────────────────────────────────────────────┐
│                  M-ops API  (Node.js / Express :3000)            │
│                                                                  │
│  ┌──────────────┐  enqueue  ┌─────────┐  dequeue  ┌──────────┐  │
│  │SlackRawSocket│ ────────► │  Redis  │ ─────────► │  Agent  │  │
│  │ (WS listener)│           │  Queue  │            │ Runtime │  │
│  └──────────────┘           └─────────┘            └────┬─────┘  │
│                                                         │ tools  │
│                                              ┌──────────▼──────┐ │
│                                              │   DeepAgent     │ │
│                                              │ (LangGraph ReAct│ │
│                                              │  + Ollama LLM)  │ │
│                                              └─────────────────┘ │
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
2. [`SlackRawSocket`](api/src/services/slack/slack.events.new.ts) receives the event over a raw WebSocket, ACKs it within 3 s, and pushes it onto the Redis `slack_queue`.
3. [`AgentService.startRuntime()`](api/src/services/agent/agent.service.ts) runs a blocking `BLPOP` loop, dequeues the message, and invokes a `DeepAgent`.
4. The agent decides which tools to call (GitHub, Slack, document search) and posts its final reply back to the originating Slack channel/thread.

---

## 🗂️ Repository Structure

```
M-ops/
├── api/                             # Node.js / Express backend (port 3000)
│   ├── docker-compose.yml           # Redis + Milvus + etcd + MinIO stack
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
└── web/                             # Next.js 15 frontend dashboard (port 3001)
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

## 🛠️ Tech Stack

| Layer | Technology |
|-------|-----------|
| **API** | Node.js, Express 5, TypeScript |
| **Agent** | LangGraph (`deepagents`), LangChain, Ollama |
| **Embeddings / LLM** | Ollama (`llama3`, `nomic-embed-text`) |
| **Vector Store** | Milvus v2.4 (768-dim COSINE, IVF_FLAT) |
| **Cache / Queue** | Redis 7 (list-based queue + KV cache) |
| **Slack** | Raw WebSocket (Socket Mode) + Slack Web API |
| **GitHub** | GitHub REST API v3 |
| **Frontend** | Next.js 15, App Router, TypeScript, Tailwind CSS |
| **Infrastructure** | Docker Compose (Redis, Milvus, etcd, MinIO) |

---

## 🚀 Quick Start

### Prerequisites

| Tool | Version | Purpose |
|------|---------|---------|
| [Node.js](https://nodejs.org) | ≥ 20 | API & Web runtime |
| [Docker](https://www.docker.com) + Docker Compose | ≥ 24 | Redis, Milvus, etcd, MinIO |
| [Ollama](https://ollama.com) | latest | Local LLM inference |
| A Slack App | — | Socket Mode + Bot token |
| A GitHub PAT | — | Default repo credentials |

### 1. Clone

```bash
git clone <repo-url> M-ops
cd M-ops
```

### 2. Start Infrastructure

```bash
cd api
docker compose up -d
docker compose ps    # wait until all services show "healthy"
```

### 3. Pull Ollama Models

```bash
ollama serve                      # start Ollama if not already running
ollama pull llama3                # reasoning LLM
ollama pull nomic-embed-text      # embedding model for RAG
```

### 4. Configure Environment Variables

**`api/.env`**
```env
SLACK_APP_TOKEN=xapp-...          # App-level token (Socket Mode)
SLACK_BOT_TOKEN=xoxb-...          # Bot OAuth token (Web API)
REDIS_URL=redis://localhost:6379
OLLAMA_MODEL=llama3
OLLAMA_BASE_URL=http://localhost:11434
MILVUS_ADDRESS=localhost:19530
MILVUS_COLLECTION=mops_agent
GITHUB_TOKEN=ghp_...
GITHUB_OWNER=your-org-or-username
GITHUB_REPO=your-default-repo
```

**`web/.env.local`**
```env
NEXT_PUBLIC_API_URL=http://localhost:3000
```

### 5. Install Dependencies

```bash
cd api && npm install
cd ../web && npm install
```

### 6. Run

```bash
# Terminal 1 — API (port 3000)
cd api && npm run dev

# Terminal 2 — Web dashboard (port 3001)
cd web && npm run dev
```

Open [http://localhost:3001](http://localhost:3001) for the dashboard.

---

## 📋 API Reference

### Agent

| Method | Path | Description |
|--------|------|-------------|
| `POST` | `/api/agent/run` | Invoke agent with a prompt for a channel |
| `POST` | `/api/agent/ingest` | Chunk + embed a document into Milvus |
| `POST` | `/api/agent/search` | Semantic search over ingested documents |

### Project

| Method | Path | Description |
|--------|------|-------------|
| `POST` | `/api/project` | Create project: Slack channel + invite users + store credentials |
| `GET` | `/api/project/available-name?title=` | Check channel name availability |
| `GET` | `/api/project/workspace-members` | List all non-bot workspace members |
| `GET` | `/api/project/:channelId` | Retrieve project record from Redis |

### GitHub

> Pass credentials via headers `x-github-token`, `x-github-owner`, `x-github-repo` (or use env var defaults).

| Method | Path | Description |
|--------|------|-------------|
| `GET` | `/api/github/pull-requests?state=` | List PRs |
| `GET` | `/api/github/issues?state=` | List issues |
| `POST` | `/api/github/issues` | Create an issue |
| `GET` | `/api/github/commits?branch=` | List commits |
| `GET` | `/api/github/repo` | Repository metadata |

### Slack

| Method | Path | Description |
|--------|------|-------------|
| `GET` | `/api/slack/members/workspace` | All workspace members |
| `GET` | `/api/slack/members/channel/:channelId` | Members of a specific channel |

---

## 🤖 Agent Tools

The agent has access to **11 tools** scoped per Slack channel:

**GitHub (5):** `createIssue` · `listPullRequests` · `listIssues` · `listCommits` · `getRepoInfo`

**Slack (5):** `slack_listChannels` · `slack_addMembers` · `slack_readHistory` · `slack_sendMessage` · `slack_createChannel`

**RAG (1):** `searchDocuments` — semantic search over ingested project documents

---

## 🌐 Dashboard

| Tab | Purpose |
|-----|---------|
| 🚀 **Create Project** | Create a private Slack channel, invite team members, store GitHub credentials |
| 📄 **Ingest Document** | Upload text/markdown into Milvus for RAG |
| 🔍 **Search Docs** | Semantic search over ingested project documents (600 ms debounce) |
| 👥 **Slack Members** | Browse workspace and channel members |

---

## 🔧 Troubleshooting

| Symptom | Likely Cause | Fix |
|---------|-------------|-----|
| `[Redis] Connection refused` | Docker not running | `docker compose up -d` in `api/` |
| `[Slack] WebSocket failed` | Invalid `SLACK_APP_TOKEN` | Regenerate token in Slack app settings |
| Milvus insert errors | Milvus not healthy yet | Wait for `docker compose ps` to show `healthy` |
| Agent returns empty response | Ollama model not pulled | `ollama pull llama3 && ollama pull nomic-embed-text` |
| `GITHUB_TOKEN` 401 errors | Expired or missing PAT | Regenerate at github.com/settings/tokens |
| Web shows `Failed to fetch` | Wrong `NEXT_PUBLIC_API_URL` | Ensure it points to the running API port |

---

## 📚 Documentation

- [`ARCHITECTURE.md`](ARCHITECTURE.md) — Full architectural deep-dive: data flows, service internals, design decisions, Milvus schema, Redis key schema
- [`SETUP.md`](SETUP.md) — Detailed step-by-step setup guide including Slack app configuration

---

## 📄 License

ISC