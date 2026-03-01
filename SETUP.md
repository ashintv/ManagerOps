
# M-ops — Setup Guide

> Get M-ops running locally in under 10 minutes.

---

## Prerequisites

| Tool | Version | Purpose |
|------|---------|---------|
| [Node.js](https://nodejs.org) | ≥ 20 | API & Web runtime |
| [Docker](https://www.docker.com) + Docker Compose | ≥ 24 | Redis, Milvus, etcd, MinIO |
| [Ollama](https://ollama.com) | latest | Local LLM inference |
| A Slack App | — | Socket Mode + Bot token |
| A GitHub PAT | — | Default repo credentials |

---

## 1. Clone the Repository

```bash
git clone <repo-url> M-ops
cd M-ops
```

---

## 2. Start Infrastructure (Docker)

All stateful services are defined in [`api/docker-compose.yml`](api/docker-compose.yml).

```bash
cd api
docker compose up -d
```

| Service | Port | Description |
|---------|------|-------------|
| Redis | `6379` | Slack event queue + project cache |
| Milvus | `19530` (gRPC), `9091` (health) | Vector store for RAG + agent memory |
| MinIO | `9001` (console) | Milvus object storage backend |
| etcd | internal | Milvus cluster metadata |

Wait until all services are healthy before starting the API:

```bash
docker compose ps    # all services should show "healthy"
```

---

## 3. Pull Ollama Models

Ollama must be running and have the required models pulled before the API starts.

```bash
# Start Ollama (if not already running as a system service)
ollama serve

# LLM — used by the agent for reasoning
ollama pull llama3

# Embedding model — used for RAG document ingestion & search
ollama pull nomic-embed-text
```

> The API reads `OLLAMA_MODEL` and `OLLAMA_BASE_URL` from the environment.  
> Default base URL is `http://localhost:11434`.

---

## 4. Create a Slack App

1. Go to [api.slack.com/apps](https://api.slack.com/apps) → **Create New App** → **From scratch**.
2. Under **Socket Mode**, enable it and generate an **App-Level Token** with scope `connections:write`. Copy the `xapp-...` token.
3. Under **OAuth & Permissions**, add the following **Bot Token Scopes**:

   | Scope | Reason |
   |-------|--------|
   | `channels:read` | List public channels |
   | `channels:write` | Create channels |
   | `channels:manage` | Manage channel membership |
   | `chat:write` | Post messages |
   | `groups:read` | List private channels |
   | `groups:write` | Create private channels |
   | `im:read` | Read DMs |
   | `mpim:read` | Read group DMs |
   | `users:read` | List workspace members |
   | `app_mentions:read` | Receive `@mention` events |
   | `channels:history` | Read channel message history |
   | `groups:history` | Read private channel history |

4. Under **Event Subscriptions** → **Subscribe to Bot Events**, add:
   - `message.channels`
   - `message.groups`
   - `app_mention`
   - `member_joined_channel`
   - `member_left_channel`
   - `channel_created`
   - `app_home_opened`

5. Install the app to your workspace. Copy the **Bot User OAuth Token** (`xoxb-...`).

---

## 5. Configure Environment Variables

### API — `api/.env`

Create `api/.env` (copy the template below):

```env
# ── Slack ──────────────────────────────────────────────────────────
SLACK_APP_TOKEN=xapp-...          # App-level token (Socket Mode)
SLACK_BOT_TOKEN=xoxb-...          # Bot OAuth token (Web API)

# ── Redis ──────────────────────────────────────────────────────────
REDIS_URL=redis://localhost:6379

# ── Ollama ─────────────────────────────────────────────────────────
OLLAMA_MODEL=llama3
OLLAMA_BASE_URL=http://localhost:11434

# ── Milvus ─────────────────────────────────────────────────────────
MILVUS_ADDRESS=localhost:19530
MILVUS_COLLECTION=mops_agent
# MILVUS_USERNAME=                # optional
# MILVUS_PASSWORD=                # optional

# ── GitHub (default / fallback credentials) ────────────────────────
GITHUB_TOKEN=ghp_...
GITHUB_OWNER=your-org-or-username
GITHUB_REPO=your-default-repo
```

> Per-project GitHub credentials are stored in Redis under `git:<channelId>` and override these defaults automatically when set via the dashboard.

### Web — `web/.env.local`

Create `web/.env.local`:

```env
NEXT_PUBLIC_API_URL=http://localhost:3000
```

---

## 6. Install Dependencies

```bash
# API
cd api
npm install

# Web
cd ../web
npm install
```

---

## 7. Run the API

```bash
cd api
npm run dev
```

The server starts on **port 3000**. On startup it will:

1. Bind Express to `:3000`
2. Connect to Redis
3. Open a WebSocket to Slack (Socket Mode)
4. Start the agent runtime loop (background `BLPOP` consumer)

Expected output:

```
Server running on port 3000
[Redis] Connected
[Slack] WebSocket connected
[AgentService] Runtime loop started
```

---

## 8. Run the Web Dashboard

```bash
cd web
npm run dev
```

Open [http://localhost:3001](http://localhost:3001) in your browser.

| Tab | What it does |
|-----|-------------|
| 🚀 Create Project | Creates a private Slack channel, invites team members, stores GitHub credentials |
| 📄 Ingest Document | Uploads text/markdown into Milvus for RAG |
| 🔍 Search Docs | Semantic search over ingested project documents |
| 👥 Slack Members | Browse workspace and channel members |

---

## 9. Verify Everything Works

### Health checks

```bash
# Redis
docker exec mops-redis redis-cli ping
# → PONG

# Milvus
curl http://localhost:9091/healthz
# → {"status":"ok"}

# API
curl http://localhost:3000/api/slack/members/workspace
# → { "members": [...] }

# Ollama
curl http://localhost:11434/api/tags
# → { "models": [...] }
```

### Test the agent via HTTP

```bash
curl -X POST http://localhost:3000/api/agent/run \
  -H "Content-Type: application/json" \
  -d '{"slackChannel": "<your-channel-id>", "userPrompt": "List open pull requests"}'
```


## 10. Production Build

```bash
# API
cd api
npm run build       # tsc → dist/
npm start           # node dist/index.js

# Web
cd web
npm run build       # next build
npm start           # next start (port 3000 by default — change NEXT_PUBLIC_API_URL accordingly)
```

---

## Troubleshooting

| Symptom | Likely Cause | Fix |
|---------|-------------|-----|
| `[Redis] Connection refused` | Docker not running | `docker compose up -d` in `api/` |
| `[Slack] WebSocket failed` | Invalid `SLACK_APP_TOKEN` | Regenerate token in Slack app settings |
| Milvus insert errors | Milvus not healthy yet | Wait for `docker compose ps` to show `healthy` |
| Agent returns empty response | Ollama model not pulled | `ollama pull llama3 && ollama pull nomic-embed-text` |
| `GITHUB_TOKEN` 401 errors | Expired or missing PAT | Regenerate at github.com/settings/tokens |
| Web shows `Failed to fetch` | Wrong `NEXT_PUBLIC_API_URL` | Ensure it points to the running API port |

---

## Project Structure (Quick Reference)

```
M-ops/
├── api/                    # Node.js / Express backend (port 3000)
│   ├── docker-compose.yml  # Redis + Milvus stack
│   ├── .env                # ← create this (see step 5)
│   └── src/
│       ├── index.ts        # Bootstrap entry point
│       ├── server.ts       # Express app + routes
│       └── services/       # Agent, Slack, GitHub, Redis, Milvus
└── web/                    # Next.js 15 dashboard (port 3001)
    ├── .env.local          # ← create this (see step 5)
    └── app/page.tsx        # Tabbed dashboard shell
```

For a full architectural deep-dive, see [`ARCHITECTURE.md`](ARCHITECTURE.md).