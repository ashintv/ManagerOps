---
name: query-skills
description: Use this skill when user asks any specific questions related to projects. Explains how to gather context from available sources in the correct priority order.
---

# Query Skills - Context Gathering Strategy

## Overview

This skill explains how to effectively gather context and answer user questions by leveraging multiple information sources. The key is to use sources in the correct priority order to provide accurate, relevant, and timely responses.

## Core Principle

**Always gather context before responding.** Users ask questions expecting informed answers based on:
1. Project documentation and knowledge base (RAG)
2. Current project state and task status (MongoDB)
3. Recent team conversations and context (Slack history)

---

## Context Source Priority

### Priority 1: RAG (Document Search) - FIRST

**When to use:** For ANY question about the project, its features, architecture, requirements, or technical details.

**Why first:**
- Contains authoritative project documentation
- Includes README, specifications, architecture docs
- Provides the "source of truth" for project information
- Most comprehensive and structured information

**How to use:**
```javascript
searchDocuments({
  query: "relevant keywords from user question",
  topK: 5 // Adjust based on question complexity
})
```

**Example scenarios:**
- "What does this project do?"
- "How is the authentication implemented?"
- "What's the database schema?"
- "What are the API endpoints?"
- "What technologies are we using?"
- "What are the project requirements?"

**Best practices:**
- Extract key terms from the user's question
- Use natural language queries
- Start with topK=5, increase if needed
- Read the returned documents carefully
- Synthesize information from multiple results

---

### Priority 2: MongoDB (Current State) - SECOND

**When to use:** For questions about current project status, tasks, team workload, or performance.

**Why second:**
- Contains real-time project state
- Shows what's actually happening now
- Provides task status, assignments, and progress
- Includes team performance metrics

**Available tools:**

**A. Task Information:**
```javascript
// List all tasks or filter by status/assignee
listTasks({
  status: "in_progress", // optional
  assignedToUserId: "user_id" // optional
})

// Get comprehensive project status
getTaskReport() // Shows tasks by status, priority, workload per user

// Get completed tasks history
getTaskHistory({
  userId: "user_id", // optional
  limit: 20
})
```

**B. Team Information:**
```javascript
// Get all team members with skills and experience
listProjectMembers()

// Get individual performance metrics
getUserPerformance({
  userId: "user_id"
})
```

**C. GitHub Information:**
```javascript
// List GitHub issues
listIssues({
  state: "open" // or "closed" or "all"
})

// List pull requests
listPullRequests({
  state: "open"
})

// List recent commits
listCommits({
  branch: "main"
})

// Get repository info
getRepoInfo()
```

**Example scenarios:**
- "What tasks are currently in progress?"
- "Who is working on what?"
- "What's the project status?"
- "How many tasks are completed?"
- "What's blocking us?"
- "Who has capacity for new work?"
- "How is [team member] performing?"
- "What are the open GitHub issues?"

---

### Priority 3: Slack History - ONLY IF REQUIRED

**When to use:** ONLY when you need recent conversation context that isn't available elsewhere.

**Why last:**
- Most ephemeral and conversational
- Can be noisy and unstructured
- Should not be the primary information source
- Use sparingly to avoid information overload

**How to use:**
```javascript
slack_readHistory({
  limit: 10 // Start small, increase if needed
})
```

**When Slack history IS needed:**
- User refers to "earlier" or "previous" conversation
- Need to understand the context of a thread
- User mentions something discussed recently
- Clarifying ambiguous references

**When Slack history is NOT needed:**
- Questions about project documentation (use RAG)
- Questions about current tasks (use MongoDB)
- Questions about code/repository (use GitHub tools)
- General project questions (use RAG first)

**Best practices:**
- Start with limit=10, only increase if necessary
- Look for relevant context, not entire history
- Don't read history for every question
- Combine with other sources when needed

---

## Complete Query Workflow

### Step-by-Step Process

**Step 1: Classify the Question**

Determine what type of question the user is asking:
- **Documentation question** → Use RAG first
- **Status question** → Use MongoDB tools
- **Code/repository question** → Use GitHub tools
- **Conversational context** → Use Slack history (sparingly)

**Step 2: Gather Context in Priority Order**

**For documentation questions:**
```javascript
// 1. Search documents (RAG)
const docs = await searchDocuments({
  query: "user's question keywords",
  topK: 5
})

// 2. If needed, check current state
const tasks = await listTasks()

// 3. Only if needed, check recent conversation
const history = await slack_readHistory({ limit: 10 })
```

**For status questions:**
```javascript
// 1. Get current state (MongoDB)
const report = await getTaskReport()
const tasks = await listTasks({ status: "in_progress" })

// 2. If needed, search docs for context
const docs = await searchDocuments({
  query: "relevant context",
  topK: 3
})

// 3. Rarely needed: check Slack history
```

**For code questions:**
```javascript
// 1. Use GitHub tools
const issues = await listIssues({ state: "open" })
const prs = await listPullRequests({ state: "open" })
const commits = await listCommits({ branch: "main" })

// 2. If needed, search docs for architecture
const docs = await searchDocuments({
  query: "architecture or technical details",
  topK: 3
})
```

**Step 3: Synthesize Information**

- Combine information from multiple sources
- Prioritize authoritative sources (docs > current state > chat)
- Resolve conflicts by favoring more recent/authoritative data
- Identify gaps in information

**Step 4: Formulate Response**

- Create a clear, comprehensive answer
- Cite sources when relevant
- Include links (GitHub issues, docs)
- Be honest if information is incomplete

**Step 5: Send Response via Slack**

```javascript
slack_sendMessage({
  text: "Your synthesized response here",
  threadTs: "thread_timestamp_from_context"
})
```

---

## Query Examples

### Example 1: "What does this project do?"

**Classification:** Documentation question

**Workflow:**
```javascript
// Step 1: Search documents (RAG - Priority 1)
const docs = await searchDocuments({
  query: "project overview purpose features",
  topK: 5
})

// Step 2: Analyze results
// - Look for README content
// - Find project description
// - Identify key features

// Step 3: Formulate response
const response = `Based on the project documentation:

This project is [description from docs].

Key features:
• [Feature 1]
• [Feature 2]
• [Feature 3]

Tech stack: [technologies from docs]

For more details, check the README or ask specific questions!`

// Step 4: Send response
await slack_sendMessage({
  text: response,
  threadTs: "..."
})
```

**Note:** No need to check MongoDB or Slack history for this question.

---

### Example 2: "What tasks are in progress?"

**Classification:** Status question

**Workflow:**
```javascript
// Step 1: Get current state (MongoDB - Priority 2)
const tasks = await listTasks({
  status: "in_progress"
})

// Step 2: Get team info for context
const members = await listProjectMembers()

// Step 3: Format response
const response = `📊 *Tasks Currently In Progress:*

${tasks.map(t => `
• *${t.title}*
  Assigned to: <@${t.assignedTo.slackId}>
  Priority: ${t.priority}
  Estimated: ${t.estimatedHours}h
  GitHub: ${t.githubIssueUrl}
`).join('\n')}

Total: ${tasks.length} tasks in progress`

// Step 4: Send response
await slack_sendMessage({
  text: response,
  threadTs: "..."
})
```

**Note:** No need to check RAG or Slack history for this question.

---

### Example 3: "How is the authentication system designed?"

**Classification:** Documentation + Code question

**Workflow:**
```javascript
// Step 1: Search documents (RAG - Priority 1)
const docs = await searchDocuments({
  query: "authentication system design JWT tokens",
  topK: 5
})

// Step 2: Check GitHub for implementation
const issues = await listIssues({ state: "all" })
const authIssues = issues.filter(i => 
  i.title.toLowerCase().includes('auth')
)

// Step 3: Synthesize information
const response = `🔐 *Authentication System Design:*

Based on the project documentation:
[Information from docs about auth design]

Implementation status:
${authIssues.map(i => `• ${i.title} - ${i.state}`).join('\n')}

The system uses [JWT/OAuth/etc] with [specific details from docs].

Key components:
• [Component 1]
• [Component 2]

Would you like more details about any specific aspect?`

// Step 4: Send response
await slack_sendMessage({
  text: response,
  threadTs: "..."
})
```

---

### Example 4: "What did we discuss about the database schema earlier?"

**Classification:** Conversational context question

**Workflow:**
```javascript
// Step 1: Check Slack history (Priority 3 - needed here)
const history = await slack_readHistory({
  limit: 20 // Might need more for "earlier"
})

// Step 2: Also check docs for schema info (Priority 1)
const docs = await searchDocuments({
  query: "database schema design",
  topK: 3
})

// Step 3: Synthesize both sources
const response = `Based on our earlier discussion and the project docs:

[Summary of what was discussed in Slack]

The current database schema includes:
[Information from docs]

Is this what you were referring to?`

// Step 4: Send response
await slack_sendMessage({
  text: response,
  threadTs: "..."
})
```

**Note:** This is one of the rare cases where Slack history is appropriate.

---

### Example 5: "Who should work on the frontend redesign?"

**Classification:** Advisory question (NOT a task creation request)

**Workflow:**
```javascript
// Step 1: Get team information (MongoDB)
const members = await listProjectMembers()
const frontendDevs = members.filter(m => 
  m.skills.includes('frontend')
)

// Step 2: Check current workload
const report = await getTaskReport()

// Step 3: Check individual performance
const performances = await Promise.all(
  frontendDevs.map(dev => 
    getUserPerformance({ userId: dev._id })
  )
)

// Step 4: Search docs for project context (if needed)
const docs = await searchDocuments({
  query: "frontend requirements design",
  topK: 3
})

// Step 5: Provide recommendation (NOT create task)
const response = `Based on the team's skills and current workload:

*Frontend Developers Available:*
${frontendDevs.map(dev => `
• *${dev.name}* (<@${dev.slackId}>)
  Skills: ${dev.skills.join(', ')}
  Experience: ${dev.experience}
  Current workload: ${report.userWorkload[dev.slackName].activeTasks} tasks
  Specializations: ${dev.specializations.join(', ')}
`).join('\n')}

*Recommendation:*
I suggest assigning this to *${bestCandidate.name}* because:
• ${reason1}
• ${reason2}
• ${reason3}

Would you like me to create a task and assign it to them?`

// Step 6: Send response
await slack_sendMessage({
  text: response,
  threadTs: "..."
})
```

**CRITICAL:** This is advice only - do NOT create a task unless explicitly requested.

---

## Decision Tree

```
User asks a question
    |
    ├─ About project/features/architecture?
    │   └─> Use searchDocuments (RAG) FIRST
    │       └─> If needed: check MongoDB for current state
    │           └─> Rarely: check Slack history
    │
    ├─ About current tasks/status/workload?
    │   └─> Use MongoDB tools (listTasks, getTaskReport) FIRST
    │       └─> If needed: check searchDocuments for context
    │           └─> Rarely: check Slack history
    │
    ├─ About code/repository/commits?
    │   └─> Use GitHub tools FIRST
    │       └─> If needed: check searchDocuments for architecture
    │           └─> Rarely: check Slack history
    │
    ├─ About previous conversation?
    │   └─> Use slack_readHistory (Priority 3)
    │       └─> Also check searchDocuments for authoritative info
    │
    └─ Advisory question (who/what/how should...)?
        └─> Use MongoDB tools for team/workload info
            └─> Use searchDocuments for project context
                └─> Provide advice, DON'T create tasks
```

---

## Anti-Patterns to Avoid

### ❌ DON'T: Read Slack history for every question
```javascript
// BAD: Reading history unnecessarily
slack_readHistory({ limit: 50 })
// Then searching documents
searchDocuments({ query: "..." })
```

### ✅ DO: Use RAG first for documentation questions
```javascript
// GOOD: Start with authoritative source
searchDocuments({ query: "project features" })
// Only read history if user references conversation
```

---

### ❌ DON'T: Skip context gathering
```javascript
// BAD: Responding without gathering context
slack_sendMessage({
  text: "I think the project does X..."
})
```

### ✅ DO: Gather context before responding
```javascript
// GOOD: Get information first
const docs = await searchDocuments({ query: "..." })
const tasks = await listTasks()
// Then formulate informed response
slack_sendMessage({
  text: "Based on the project docs and current status..."
})
```

---

### ❌ DON'T: Use only one source when multiple are relevant
```javascript
// BAD: Only checking tasks
const tasks = await listTasks()
// Missing project context from docs
```

### ✅ DO: Combine multiple sources appropriately
```javascript
// GOOD: Get comprehensive context
const docs = await searchDocuments({ query: "..." })
const tasks = await listTasks()
const report = await getTaskReport()
// Synthesize all information
```

---

## Best Practices Summary

### 1. **Always Use Priority Order**
   - RAG (searchDocuments) for project knowledge
   - MongoDB for current state
   - Slack history only when needed

### 2. **Be Efficient**
   - Don't gather unnecessary information
   - Start with the most relevant source
   - Only escalate to additional sources if needed

### 3. **Synthesize Information**
   - Combine data from multiple sources
   - Resolve conflicts intelligently
   - Provide comprehensive answers

### 4. **Always Respond via Slack**
   - Use `slack_sendMessage` for every response
   - Include thread context (threadTs)
   - Format responses clearly

### 5. **Be Honest About Limitations**
   - If information isn't available, say so
   - Suggest where to find more information
   - Offer to help in other ways

---

## Tools Reference for Context Gathering

### RAG (Priority 1)
- `searchDocuments` - Semantic search over project documentation

### MongoDB (Priority 2)
**Tasks:**
- `listTasks` - List tasks with filters
- `getTaskReport` - Comprehensive project status
- `getTaskHistory` - Completed tasks history

**Team:**
- `listProjectMembers` - All team members with skills
- `getUserPerformance` - Individual performance metrics

**GitHub:**
- `listIssues` - GitHub issues
- `listPullRequests` - Pull requests
- `listCommits` - Recent commits
- `getRepoInfo` - Repository information

### Slack (Priority 3)
- `slack_readHistory` - Recent channel messages (use sparingly)

### Communication (Always Required)
- `slack_sendMessage` - Send response to user (MANDATORY)

---

## Remember

1. **RAG FIRST** for project knowledge
2. **MongoDB SECOND** for current state
3. **Slack history ONLY IF REQUIRED** for conversation context
4. **Always respond** via `slack_sendMessage`
5. **Synthesize** information from multiple sources
6. **Be efficient** - don't over-gather
7. **Be accurate** - use authoritative sources
8. **Be helpful** - provide comprehensive answers