# M-ops — Data Flow Documentation

> Comprehensive documentation of all data flows in the M-ops system, including message processing, user authentication, project creation, and document ingestion.

---

## Table of Contents

1. [Overview](#overview)
2. [Core Message Flow](#core-message-flow)
3. [User Authentication Flow](#user-authentication-flow)
4. [Project Creation Flow](#project-creation-flow)
5. [Document Ingestion & Search Flow](#document-ingestion--search-flow)
6. [GitHub Integration Flow](#github-integration-flow)
7. [Data Storage Patterns](#data-storage-patterns)
8. [Error Handling & Recovery](#error-handling--recovery)

---

## Overview

M-ops uses a **event-driven architecture** with the following key components:

- **Kafka**: Message queue for asynchronous event processing
- **MongoDB**: Primary database for users, projects, and credentials
- **Milvus**: Vector database for RAG (document embeddings)
- **Slack**: Real-time communication via Socket Mode WebSocket
- **Ollama**: Local LLM for agent reasoning

---

## Core Message Flow

### 1. Slack Message → Agent Response

```
┌─────────────────────────────────────────────────────────────────────┐
│ STEP 1: User sends message in Slack                                 │
│ • User types message in channel or DMs bot                          │
│ • User @mentions bot in channel                                     │
└────────────────────────────┬────────────────────────────────────────┘
                             │
                             ▼
┌─────────────────────────────────────────────────────────────────────┐
│ STEP 2: Slack Platform sends event via Socket Mode                  │
│ • WebSocket connection (wss://...)                                  │
│ • Event type: "message" or "app_mention"                            │
│ • Includes: channelId, userId, text, ts, threadTs                   │
└────────────────────────────┬────────────────────────────────────────┘
                             │
                             ▼
┌─────────────────────────────────────────────────────────────────────┐
│ STEP 3: SlackRawSocket receives and processes event                 │
│ File: api/src/services/slack/slack.events.new.ts                    │
│                                                                      │
│ 3.1 Receive WebSocket frame                                         │
│     └─ handleFrame(data)                                            │
│                                                                      │
│ 3.2 Deduplication check                                             │
│     └─ Check envelope_id in seenEnvelopes Set (rolling 500)        │
│     └─ If duplicate: ACK and skip                                   │
│                                                                      │
│ 3.3 Send ACK to Slack (< 3 seconds required)                        │
│     └─ ws.send(JSON.stringify({ envelope_id }))                     │
│                                                                      │
│ 3.4 Process event asynchronously                                    │
│     └─ processEvent(payload)                                        │
│         ├─ Extract inner event (message/app_mention)                │
│         ├─ Skip if bot message (bot_id, bot_profile, subtype)       │
│         ├─ Strip @mention tag from app_mention events               │
│         └─ Build SlackQueueMessage object                           │
│                                                                      │
│ 3.5 Bot message filtering (first layer)                             │
│     └─ shouldFilterMessage() checks:                                │
│         ├─ userId === SLACK_BOT_USER_ID                             │
│         ├─ raw.bot_id exists                                        │
│         ├─ raw.bot_profile exists                                   │
│         └─ raw.subtype (except thread_broadcast)                    │
│                                                                      │
│ 3.6 Produce to Kafka                                                │
│     └─ kafka_service.sendMessage(CHANNELS.SLACK_QUEUE, message)     │
└────────────────────────────┬────────────────────────────────────────┘
                             │
                             ▼
┌─────────────────────────────────────────────────────────────────────┐
│ STEP 4: Kafka stores message in topic                               │
│ Topic: slack_queue                                                   │
│ Broker: localhost:9092                                               │
│ • Message persisted to disk                                         │
│ • Available for consumer to read                                    │
└────────────────────────────┬────────────────────────────────────────┘
                             │
                             ▼
┌─────────────────────────────────────────────────────────────────────┐
│ STEP 5: AgentService consumes from Kafka                            │
│ File: api/src/services/agent/agent.service.ts                       │
│                                                                      │
│ 5.1 Consumer subscribed to slack_queue topic                        │
│     └─ kafka.subscribe(CHANNELS.SLACK_QUEUE, handler)               │
│     └─ Consumer group: "mops-service-group"                         │
│     └─ From latest offset (no replay on restart)                    │
│                                                                      │
│ 5.2 Receive message from Kafka                                      │
│     └─ Parse JSON payload                                           │
│                                                                      │
│ 5.3 Bot message filtering (second layer - defense in depth)         │
│     └─ Check raw.bot_id, raw.bot_profile                            │
│     └─ Skip if bot message                                          │
│                                                                      │
│ 5.4 Validate message structure                                      │
│     └─ Check required fields: channelId, userId, eventType          │
│     └─ Filter event types: message, app_mention, project_init       │
│     └─ Skip empty text                                              │
│                                                                      │
│ 5.5 Build agent for channel                                         │
│     └─ buildAgent(channelId)                                        │
│         ├─ Load tools from ToolService                              │
│         │   └─ Fetch git credentials from MongoDB                   │
│         │       └─ GitCredentials.findOne({ channelId })            │
│         │   └─ Create 11 tools (5 GitHub + 5 Slack + 1 search)     │
│         ├─ Create DeepAgent with Ollama model                       │
│         └─ Attach MilvusStore for memory                            │
│                                                                      │
│ 5.6 Prepare query with context                                      │
│     └─ Include: channelId, userId, threadTs, message text           │
│                                                                      │
│ 5.7 Invoke agent                                                    │
│     └─ agent.invoke({ messages: [{ role: "user", content }] })     │
│         └─ Agent uses ReAct loop:                                   │
│             ├─ Reason about task                                    │
│             ├─ Select tool to use                                   │
│             ├─ Execute tool                                         │
│             ├─ Observe result                                       │
│             └─ Repeat until task complete                           │
│                                                                      │
│ 5.8 Agent uses slack_sendMessage tool to respond                    │
│     └─ Tool calls slack_service.sendMessage()                       │
│         └─ POST to Slack API: chat.postMessage                      │
│             ├─ channel: channelId                                   │
│             ├─ text: agent response                                 │
│             └─ thread_ts: threadTs (if replying in thread)          │
└─────────────────────────────────────────────────────────────────────┘
                             │
                             ▼
┌─────────────────────────────────────────────────────────────────────┐
│ STEP 6: User sees response in Slack                                 │
│ • Message appears in channel or thread                              │
│ • User can continue conversation                                    │
└─────────────────────────────────────────────────────────────────────┘
```

**Key Points:**
- **Double bot filtering**: Once at producer (SlackRawSocket), once at consumer (AgentService)
- **Async processing**: ACK sent immediately, processing happens asynchronously
- **No message loss**: Kafka persists messages until consumed
- **Agent uses tools**: Response sent via tool, not manually by AgentService

---

## User Authentication Flow

### 2. User Signup with OTP Verification

```
┌─────────────────────────────────────────────────────────────────────┐
│ STEP 1: User requests OTP                                           │
│ POST /api/user/request-otp                                          │
│ Body: { slackId: "U123..." }                                        │
└────────────────────────────┬────────────────────────────────────────┘
                             │
                             ▼
┌─────────────────────────────────────────────────────────────────────┐
│ STEP 2: Server generates and sends OTP                              │
│ File: api/src/routes/user.route.ts                                  │
│                                                                      │
│ 2.1 Check if user exists                                            │
│     └─ User.findOne({ slackId })                                    │
│     └─ purpose = existingUser ? "login" : "signup"                  │
│                                                                      │
│ 2.2 Generate 6-digit OTP                                            │
│     └─ Math.floor(100000 + Math.random() * 900000)                  │
│                                                                      │
│ 2.3 Delete existing OTPs for this user                              │
│     └─ OTP.deleteMany({ slackId })                                  │
│                                                                      │
│ 2.4 Create OTP record in MongoDB                                    │
│     └─ new OTP({                                                    │
│           slackId,                                                  │
│           otp: otpCode,                                             │
│           purpose,                                                  │
│           verified: false,                                          │
│           expiresAt: Date.now() + 10 minutes                        │
│         })                                                          │
│     └─ TTL index auto-deletes after expiration                      │
│                                                                      │
│ 2.5 Send OTP via Slack DM                                           │
│     └─ slack_service.sendMessage(slackId, message)                  │
│         └─ POST to Slack API: chat.postMessage                      │
│             └─ channel: slackId (DM channel)                        │
│                                                                      │
│ Response: { message, expiresIn, purpose, userExists }               │
└────────────────────────────┬────────────────────────────────────────┘
                             │
                             ▼
┌─────────────────────────────────────────────────────────────────────┐
│ STEP 3: User receives OTP in Slack DM                               │
│ • Bot sends DM with 6-digit code                                    │
│ • User copies code                                                  │
└────────────────────────────┬────────────────────────────────────────┘
                             │
                             ▼
┌─────────────────────────────────────────────────────────────────────┐
│ STEP 4: User submits OTP for verification                           │
│ POST /api/user/verify-otp                                           │
│ Body: { slackId: "U123...", otp: "123456" }                         │
└────────────────────────────┬────────────────────────────────────────┘
                             │
                             ▼
┌─────────────────────────────────────────────────────────────────────┐
│ STEP 5: Server verifies OTP                                         │
│ File: api/src/routes/user.route.ts                                  │
│                                                                      │
│ 5.1 Find valid OTP                                                  │
│     └─ OTP.findOne({                                                │
│           slackId,                                                  │
│           otp,                                                      │
│           verified: false,                                          │
│           expiresAt: { $gt: new Date() }                            │
│         })                                                          │
│                                                                      │
│ 5.2 Mark OTP as verified                                            │
│     └─ otpRecord.verified = true                                    │
│     └─ otpRecord.save()                                             │
│                                                                      │
│ 5.3 If purpose is "login"                                           │
│     └─ User.findOne({ slackId })                                    │
│     └─ Generate JWT token                                           │
│         └─ generateToken({ slackId, slackName, email })             │
│     └─ Delete used OTP                                              │
│     └─ Return: { token, user }                                      │
│                                                                      │
│ 5.4 If purpose is "signup"                                          │
│     └─ Return: { verified: true, purpose: "signup" }                │
│     └─ User proceeds to profile form                                │
└────────────────────────────┬────────────────────────────────────────┘
                             │
                             ▼
┌─────────────────────────────────────────────────────────────────────┐
│ STEP 6: User completes signup (if new user)                         │
│ POST /api/user/signup                                               │
│ Body: { slackId, slackName, name, email, role, skills, ... }        │
└────────────────────────────┬────────────────────────────────────────┘
                             │
                             ▼
┌─────────────────────────────────────────────────────────────────────┐
│ STEP 7: Server creates user account                                 │
│ File: api/src/routes/user.route.ts                                  │
│                                                                      │
│ 7.1 Verify OTP was verified                                         │
│     └─ OTP.findOne({ slackId, purpose: "signup", verified: true })  │
│                                                                      │
│ 7.2 Check if user already exists                                    │
│     └─ User.findOne({ slackId })                                    │
│     └─ Return 409 if exists                                         │
│                                                                      │
│ 7.3 Create user in MongoDB                                          │
│     └─ new User(userData).save()                                    │
│                                                                      │
│ 7.4 Delete used OTP                                                 │
│     └─ OTP.deleteOne({ _id: verifiedOTP._id })                      │
│                                                                      │
│ 7.5 Generate JWT token for immediate login                          │
│     └─ generateToken({ slackId, slackName, email })                 │
│                                                                      │
│ Response: { message, user, token }                                  │
└─────────────────────────────────────────────────────────────────────┘
```

**MongoDB Collections Used:**
- `users`: User profiles with skills, experience, availability
- `otps`: Temporary OTP records with TTL index (auto-expire after 10 min)

---

## Project Creation Flow

### 3. Create Project with Slack Channel & GitHub Integration

```
┌─────────────────────────────────────────────────────────────────────┐
│ STEP 1: User submits project creation form                          │
│ POST /api/project                                                    │
│ Body: {                                                              │
│   users: [{ slackId, slackName, role, ... }],                       │
│   metadata: { title, description, priority, status, ... },          │
│   git: { token, repoName, user, org, branch }                       │
│ }                                                                    │
└────────────────────────────┬────────────────────────────────────────┘
                             │
                             ▼
┌─────────────────────────────────────────────────────────────────────┐
│ STEP 2: Server validates and processes request                      │
│ File: api/src/routes/project.route.ts                               │
│                                                                      │
│ 2.1 Validate with Zod schema                                        │
│     └─ CreateProjectSchema.safeParse(req.body)                      │
│                                                                      │
│ 2.2 Slugify project title to channel name                           │
│     └─ slugifyTitle(metadata.title)                                 │
│         └─ lowercase, alphanumeric + hyphens, max 80 chars          │
│         └─ Example: "My Project" → "my-project"                     │
│                                                                      │
│ 2.3 Check if channel name already exists                            │
│     └─ fetchExistingChannelNames()                                  │
│         └─ Slack API: conversations.list (paginated)                │
│         └─ Returns Set<string> of all channel names                 │
│     └─ If exists: return 409 with suggestion                        │
└────────────────────────────┬────────────────────────────────────────┘
                             │
                             ▼
┌─────────────────────────────────────────────────────────────────────┐
│ STEP 3: Create Slack channel                                        │
│                                                                      │
│ 3.1 Create private channel                                          │
│     └─ slack_service.createChannel(channelName, private=true)       │
│         └─ POST to Slack API: conversations.create                  │
│             └─ name: channelName                                    │
│             └─ is_private: true                                     │
│                                                                      │
│ 3.2 Extract channel details                                         │
│     └─ slackChannelId: createResult.channel.id                      │
│     └─ slackChannelName: createResult.channel.name                  │
└────────────────────────────┬────────────────────────────────────────┘
                             │
                             ▼
┌─────────────────────────────────────────────────────────────────────┐
│ STEP 4: Invite team members to channel                              │
│                                                                      │
│ 4.1 Extract user Slack IDs                                          │
│     └─ userSlackIds = users.map(u => u.slackId)                     │
│                                                                      │
│ 4.2 Invite all users                                                │
│     └─ slack_service.addMembersToChannel(channelId, userSlackIds)   │
│         └─ POST to Slack API: conversations.invite                  │
│             └─ channel: slackChannelId                              │
│             └─ users: comma-separated slackIds                      │
│                                                                      │
│ 4.3 Track invite errors (non-fatal)                                 │
│     └─ inviteErrors[] array for partial failures                    │
└────────────────────────────┬────────────────────────────────────────┘
                             │
                             ▼
┌─────────────────────────────────────────────────────────────────────┐
│ STEP 5: Store data in MongoDB                                       │
│                                                                      │
│ 5.1 Create/update User documents                                    │
│     └─ For each user in users array:                                │
│         └─ User.findOneAndUpdate(                                   │
│               { slackId },                                          │
│               { $set: userData },                                   │
│               { upsert: true }                                      │
│             )                                                       │
│         └─ Collect ObjectIds for channel.team.users                 │
│                                                                      │
│ 5.2 Create Channel document                                         │
│     └─ new Channel({                                                │
│           slackChannelId,                                           │
│           slackChannelName,                                         │
│           metadata: { title, description, priority, status, ... },  │
│           git: { repoName, user, org, branch, private },            │
│           team: {                                                   │
│             users: [ObjectId, ...],                                 │
│             invited: [ObjectId, ...],                               │
│             pending: []                                             │
│           },                                                        │
│           inviteErrors                                              │
│         }).save()                                                   │
│                                                                      │
│ 5.3 Store Git credentials separately                                │
│     └─ new GitCredentials({                                         │
│           channelId: slackChannelId,                                │
│           token: git.token,                                         │
│           owner: git.org || git.user,                               │
│           repo: git.repoName                                        │
│         }).save()                                                   │
│     └─ Separate collection for security (not in channel doc)        │
│                                                                      │
│ 5.4 Send initialization message to Kafka                            │
│     └─ kafka_service.sendMessage(CHANNELS.SLACK_QUEUE, {            │
│           eventType: "project_init",                                │
│           channelId: slackChannelId,                                │
│           userId: "SYSTEM",                                         │
│           text: "Project initialized. Type 'help' for commands."    │
│         })                                                          │
│     └─ Agent will process and send welcome message                  │
│                                                                      │
│ Response: {                                                          │
│   message: "Project created successfully",                          │
│   project: { id, slackChannelId, slackChannelName, ... }            │
│ }                                                                    │
└─────────────────────────────────────────────────────────────────────┘
```

**MongoDB Collections Used:**
- `users`: Team member profiles
- `channels`: Project metadata, team assignments, git config
- `gitcredentials`: Per-channel GitHub tokens (separate for security)

**Kafka Topics Used:**
- `slack_queue`: Project initialization message triggers welcome message

---

## Document Ingestion & Search Flow

### 4. Ingest Document for RAG

```
┌─────────────────────────────────────────────────────────────────────┐
│ STEP 1: User uploads document via dashboard                         │
│ POST /api/agent/ingest                                              │
│ Body: {                                                              │
│   channelId: "C123...",                                             │
│   filename: "README.md",                                            │
│   content: "# Project Documentation\n..."                           │
│ }                                                                    │
└────────────────────────────┬────────────────────────────────────────┘
                             │
                             ▼
┌─────────────────────────────────────────────────────────────────────┐
│ STEP 2: Server processes document                                   │
│ File: api/src/routes/agent.route.ts                                 │
│                                                                      │
│ 2.1 Validate request                                                │
│     └─ Check channelId, filename, content                           │
│                                                                      │
│ 2.2 Call AgentService.ingestDocument()                              │
│     └─ agent_service.ingestDocument(content, filename, channelId)   │
└────────────────────────────┬────────────────────────────────────────┘
                             │
                             ▼
┌─────────────────────────────────────────────────────────────────────┐
│ STEP 3: MilvusStore processes and stores document                   │
│ File: api/src/services/agent/milvus.store.ts                        │
│                                                                      │
│ 3.1 Chunk document text                                             │
│     └─ chunkText(content, chunkSize=2000, overlap=200)              │
│         └─ Split into overlapping chunks                            │
│         └─ Example: 10KB doc → ~5 chunks                            │
│                                                                      │
│ 3.2 Generate embeddings for each chunk                              │
│     └─ OllamaEmbeddings.embedDocuments(chunks)                      │
│         └─ Model: nomic-embed-text                                  │
│         └─ Dimension: 768                                           │
│         └─ Returns: array of 768-dim vectors                        │
│                                                                      │
│ 3.3 Generate document ID                                            │
│     └─ docId = crypto.randomUUID()                                  │
│                                                                      │
│ 3.4 Prepare rows for Milvus                                         │
│     └─ For each chunk (index i):                                    │
│         └─ {                                                        │
│               id: `${docId}/${i}`,                                  │
│               doc_id: docId,                                        │
│               channel_id: channelId,                                │
│               filename,                                             │
│               chunk_idx: i,                                         │
│               text: chunks[i],                                      │
│               ingested_at: new Date().toISOString(),                │
│               vec: vectors[i]                                       │
│             }                                                       │
│                                                                      │
│ 3.5 Insert into Milvus collection                                   │
│     └─ client.insert({                                              │
│           collection_name: "agent_kv_docs",                         │
│           data: rows                                                │
│         })                                                          │
│     └─ Collection schema:                                           │
│         ├─ id: VarChar(512) [primary key]                           │
│         ├─ doc_id: VarChar(128)                                     │
│         ├─ channel_id: VarChar(128) [indexed]                       │
│         ├─ filename: VarChar(512)                                   │
│         ├─ chunk_idx: Int32                                         │
│         ├─ text: VarChar(65535)                                     │
│         ├─ ingested_at: VarChar(64)                                 │
│         └─ vec: FloatVector(768) [IVF_FLAT index, COSINE metric]    │
│                                                                      │
│ Response: { docId, filename, channelId, message }                   │
└─────────────────────────────────────────────────────────────────────┘
```

### 5. Search Documents (RAG Query)

```
┌─────────────────────────────────────────────────────────────────────┐
│ STEP 1: User searches or agent calls searchDocuments tool           │
│ POST /api/agent/search                                              │
│ Body: {                                                              │
│   query: "How does authentication work?",                           │
│   channelId: "C123..." (optional),                                  │
│   topK: 5                                                            │
│ }                                                                    │
└────────────────────────────┬────────────────────────────────────────┘
                             │
                             ▼
┌─────────────────────────────────────────────────────────────────────┐
│ STEP 2: MilvusStore performs semantic search                        │
│ File: api/src/services/agent/milvus.store.ts                        │
│                                                                      │
│ 2.1 Generate query embedding                                        │
│     └─ OllamaEmbeddings.embedDocuments([query])                     │
│         └─ Returns: 768-dim vector                                  │
│                                                                      │
│ 2.2 Build search filter (if channelId provided)                     │
│     └─ filter: `channel_id == "${channelId}"`                       │
│     └─ Searches only documents for this project                     │
│                                                                      │
│ 2.3 Perform vector similarity search                                │
│     └─ client.search({                                              │
│           collection_name: "agent_kv_docs",                         │
│           data: [queryVector],                                      │
│           filter,                                                   │
│           limit: topK,                                              │
│           output_fields: ["doc_id", "filename", "chunk_idx",        │
│                           "text", "channel_id"],                    │
│           metric_type: "COSINE"                                     │
│         })                                                          │
│     └─ Returns top-K most similar chunks                            │
│                                                                      │
│ 2.4 Format results                                                  │
│     └─ results.map(r => ({                                          │
│           docId: r.doc_id,                                          │
│           filename: r.filename,                                     │
│           chunkIdx: r.chunk_idx,                                    │
│           text: r.text,                                             │
│           score: r.score                                            │
│         }))                                                         │
│                                                                      │
│ Response: { results: [...] }                                        │
└─────────────────────────────────────────────────────────────────────┘
```

**Milvus Collections Used:**
- `agent_kv`: Agent memory/state (4-dim zero vectors, FLAT index)
- `agent_kv_docs`: Document chunks (768-dim embeddings, IVF_FLAT index)

---

## GitHub Integration Flow

### 6. Agent Creates GitHub Issue

```
┌─────────────────────────────────────────────────────────────────────┐
│ STEP 1: User asks agent to create issue                             │
│ Slack message: "@bot create issue: Fix login bug"                   │
└────────────────────────────┬────────────────────────────────────────┘
                             │
                             ▼
┌─────────────────────────────────────────────────────────────────────┐
│ STEP 2: Message flows through Kafka to Agent                        │
│ (See Core Message Flow above)                                       │
└────────────────────────────┬────────────────────────────────────────┘
                             │
                             ▼
┌─────────────────────────────────────────────────────────────────────┐
│ STEP 3: Agent reasons and selects createIssue tool                  │
│ File: api/src/services/agent/agent.tools.service.ts                 │
│                                                                      │
│ 3.1 Agent analyzes user request                                     │
│     └─ Identifies intent: create GitHub issue                       │
│                                                                      │
│ 3.2 Agent calls createIssue tool                                    │
│     └─ tool.invoke({                                                │
│           title: "Fix login bug",                                   │
│           body: "User reported login issues...",                    │
│           labels: ["bug"]                                           │
│         })                                                          │
└────────────────────────────┬────────────────────────────────────────┘
                             │
                             ▼
┌─────────────────────────────────────────────────────────────────────┐
│ STEP 4: Tool loads credentials and calls GitHub API                 │
│                                                                      │
│ 4.1 Load channel-specific credentials                               │
│     └─ GitCredentials.findOne({ channelId })                        │
│         └─ Returns: { token, owner, repo }                          │
│     └─ Fallback to env vars if not found                            │
│                                                                      │
│ 4.2 Call GitHubService                                              │
│     └─ git_service.createIssue(credentials, { title, body, ... })   │
│         └─ POST to GitHub API: /repos/{owner}/{repo}/issues         │
│             └─ Headers: Authorization: token {token}                │
│             └─ Body: { title, body, labels }                        │
│                                                                      │
│ 4.3 Return result to agent                                          │
│     └─ { number, html_url, state, ... }                             │
└────────────────────────────┬────────────────────────────────────────┘
                             │
                             ▼
┌─────────────────────────────────────────────────────────────────────┐
│ STEP 5: Agent formats response and sends to Slack                   │
│                                                                      │
│ 5.1 Agent processes tool result                                     │
│     └─ Formats user-friendly message                                │
│                                                                      │
│ 5.2 Agent calls slack_sendMessage tool                              │
│     └─ Sends: "✅ Created issue #42: Fix login bug"                 │
│         └─ Includes link to GitHub issue                            │
└─────────────────────────────────────────────────────────────────────┘
```

**GitHub Tools Available:**
1. `createIssue`: Create new issue
2. `listPullRequests`: List PRs by state
3. `listIssues`: List issues by state
4. `listCommits`: List commits for branch
5. `getRepoInfo`: Get repository metadata

---

## Data Storage Patterns

### MongoDB Collections

#### 1. Users Collection
```javascript
{
  _id: ObjectId("..."),
  slackId: "U123ABC",           // Unique, indexed
  slackName: "john.doe",
  name: "John Doe",
  email: "john@example.com",
  role: "Senior Engineer",
  skills: ["Node.js", "React", "Python"],
  specializations: ["Backend", "DevOps"],
  experience: {
    years: 5,
    level: "senior",
    summary: "Full-stack developer..."
  },
  timezone: "America/New_York",
  availability: "full-time",
  github: "johndoe",
  metadata: {},
  createdAt: ISODate("2024-01-01T00:00:00Z"),
  updatedAt: ISODate("2024-01-01T00:00:00Z")
}
```

#### 2. Channels Collection
```javascript
{
  _id: ObjectId("..."),
  slackChannelId: "C123ABC",    // Unique, indexed
  slackChannelName: "project-alpha",
  metadata: {
    title: "Project Alpha",
    description: "New feature development",
    tags: ["backend", "api"],
    priority: "high",
    status: "active",
    startDate: ISODate("2024-01-01"),
    endDate: ISODate("2024-03-01"),
    slackChannel: "C123ABC"
  },
  git: {
    repoName: "project-alpha",
    user: "johndoe",
    org: "acme-corp",
    branch: "main",
    private: true
  },
  team: {
    users: [ObjectId("..."), ...],      // References to User docs
    invited: [ObjectId("..."), ...],
    pending: []
  },
  inviteErrors: [],
  createdAt: ISODate("2024-01-01T00:00:00Z"),
  updatedAt: ISODate("2024-01-01T00:00:00Z")
}
```

#### 3. GitCredentials Collection
```javascript
{
  _id: ObjectId("..."),
  channelId: "C123ABC",         // Unique, indexed
  token: "ghp_...",             // GitHub PAT
  owner: "acme-corp",           // Org or user
  repo: "project-alpha",
  createdAt: ISODate("2024-01-01T00:00:00Z"),
  updatedAt: ISODate("2024-01-01T00:00:00Z")
}
```

#### 4. OTPs Collection
```javascript
{
  _id: ObjectId("..."),
  slackId: "U123ABC",           // Indexed
  otp: "123456",
  purpose: "signup",            // "signup" | "login" | "password_reset"
  verified: false,
  expiresAt: ISODate("2024-01-01T00:10:00Z"),  // TTL indexed
  createdAt: ISODate("2024-01-01T00:00:00Z")
}
// TTL index: { expiresAt: 1 }, expireAfterSeconds: 0
// Auto-deletes documents after expiresAt
```

### Milvus Collections

#### 1. agent_kv (Agent Memory)
```
Schema:
- id: VarChar(512) [primary key]
- ns: VarChar(1024)
- item_key: VarChar(512)
- payload: VarChar(65535)
- created_at: VarChar(64)
- updated_at: VarChar(64)
- vec: FloatVector(4) [zero vector placeholder]

Index: FLAT, L2 metric
Purpose: LangGraph agent state/memory
```

#### 2. agent_kv_docs (RAG Documents)
```
Schema:
- id: VarChar(512) [primary key] = "{docId}/{chunkIdx}"
- doc_id: VarChar(128)
- channel_id: VarChar(128) [indexed for filtering]
- filename: VarChar(512)
- chunk_idx: Int32
- text: VarChar(65535)
- ingested_at: VarChar(64)
- vec: FloatVector(768) [nomic-embed-text embeddings]

Index: IVF_FLAT, nlist=128, COSINE metric
Purpose: Semantic search over project documents
```

### Kafka Topics

#### slack_queue
```
Topic: slack_queue
Partitions: 1 (default)
Replication: 1 (single broker)
Consumer Group: mops-service-group

Message Format:
{
  eventType: "message" | "app_mention" | "project_init",
  channelId: "C123ABC",
  userId: "U123ABC",
  text: "User message text",
  ts: "1234567890.123456",
  threadTs: "1234567890.123456" (optional),
  raw: { /* original Slack event */ }
}

Retention: 7 days (default)
Cleanup Policy: delete
```

---

## Error Handling & Recovery

### 1. Kafka Consumer Failures

**Scenario**: Consumer crashes while processing message

**Recovery**:
1. Kafka retains message (not committed)
2. Consumer restarts and rejoins group
3. Message redelivered from last committed offset
4. Idempotency: Agent checks if already processed (via Milvus state)

### 2. Slack WebSocket Disconnection

**Scenario**: Network issue or Slack restart

**Recovery**:
1. `SlackRawSocket` detects close event
2. Exponential backoff reconnect: 1s → 2s → 4s → ... → 30s max
3. Deduplication prevents reprocessing on reconnect
4. No message loss (Slack buffers events)

### 3. MongoDB Connection Loss

**Scenario**: MongoDB becomes unavailable

**Recovery**:
1. Mongoose auto-reconnect (built-in)
2. Operations queue until reconnection
3. Application continues serving cached data
4. Health check endpoint reports degraded state

### 4. Milvus Unavailable

**Scenario**: Milvus service down

**Recovery**:
1. Agent continues without RAG (uses LLM knowledge only)
2. Document ingestion fails gracefully with error message
3. Search returns empty results
4. System remains operational for non-RAG tasks

### 5. GitHub API Rate Limiting

**Scenario**: Too many API calls

**Recovery**:
1. GitHub returns 403 with rate limit headers
2. Tool returns error to agent
3. Agent informs user: "Rate limit reached, try again in X minutes"
4. No retry (user must wait)

### 6. Ollama Model Unavailable

**Scenario**: Ollama service down or model not loaded

**Recovery**:
1. Agent invocation fails with connection error
2. `AgentService` catches error
3. Sends user-friendly error to Slack
4. Message remains in Kafka (can retry manually)

---

## Performance Considerations

### Message Processing Latency

```
Slack Event → User sees response
├─ WebSocket receive: ~50ms
├─ Kafka produce: ~10ms
├─ Kafka consume: ~5ms
├─ Agent build (cached): ~100ms
├─ Agent reasoning: 2-10s (depends on complexity)
│   ├─ Tool calls: 100-500ms each
│   └─ LLM inference: 1-5s per turn
└─ Slack API send: ~200ms

Total: 3-15 seconds typical
```

### Throughput

- **Kafka**: 10,000+ messages/sec (single partition)
- **MongoDB**: 1,000+ writes/sec (single instance)
- **Milvus**: 100+ searches/sec (768-dim, IVF_FLAT)
- **Ollama**: 1-5 requests/sec (depends on model size)

**Bottleneck**: Ollama LLM inference (CPU-bound)

### Scaling Strategies

1. **Horizontal scaling**: Multiple API instances, shared Kafka/MongoDB
2. **Kafka partitioning**: Partition by channelId for parallel processing
3. **Ollama GPU**: Use GPU for 10x faster inference
4. **Milvus sharding**: Distribute vectors across multiple nodes
5. **MongoDB replica set**: Read replicas for high-read workloads

---

## Security Considerations

### 1. Credential Storage

- **GitHub tokens**: Stored in MongoDB `gitcredentials` collection
- **Slack tokens**: Environment variables only (never in DB)
- **JWT secrets**: Environment variables only
- **Encryption**: Consider encrypting tokens at rest (future enhancement)

### 2. Authentication

- **OTP verification**: Required for signup/login
- **JWT tokens**: Expire after 7 days
- **Slack verification**: Bot user ID filtering prevents impersonation

### 3. Authorization

- **Channel isolation**: Git credentials scoped per channel
- **User permissions**: Slack workspace permissions enforced
- **Tool access**: Agent can only access configured repositories

### 4. Data Privacy

- **Local LLM**: All inference on-premises (no data sent to external APIs)
- **Message filtering**: Bot messages never processed by agent
- **Audit trail**: All operations logged with timestamps

---

## Monitoring & Observability

### Key Metrics to Track

1. **Kafka lag**: Consumer offset vs. producer offset
2. **Message processing time**: End-to-end latency
3. **Error rate**: Failed agent invocations
4. **MongoDB operations**: Query latency, connection pool
5. **Milvus search latency**: Vector search performance
6. **Ollama inference time**: LLM response time

### Logging

All services log to console with structured format:
```
[Service] 🔵 INFO: Message
[Service] ⚠️ WARN: Warning
[Service] ❌ ERROR: Error details
[Service] ✅ SUCCESS: Operation complete
```

### Health Checks

Implement `/health` endpoint:
```javascript
GET /health
Response: {
  status: "healthy" | "degraded" | "unhealthy",
  services: {
    mongodb: "connected",
    kafka: "connected",
    milvus: "connected",
    ollama: "connected",
    slack: "connected"
  },
  uptime: 3600,
  version: "1.0.0"
}
```

---

**End of Data Flow Documentation**

For architecture details, see [ARCHITECTURE.md](./ARCHITECTURE.md)