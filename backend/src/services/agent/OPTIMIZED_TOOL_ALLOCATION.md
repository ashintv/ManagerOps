# Optimized Tool Allocation for Sub-Agents

## Current Problem
The existing tool allocation is inefficient:
- **Report Agent**: Only has `searchDocuments` but may need task data for comprehensive reports
- **Query Agent**: Only has `searchDocuments` and `listProjectMembers` but may need task info for queries
- **Task Allocator**: Has task tools but lacks team/workload visibility for intelligent assignment

## Optimized Tool Distribution

### 1. **Deep Agent (Main Orchestrator)**
**Role**: Message routing, conversation management, Slack interactions

**Tools**:
- `slack_sendMessage` - Send messages to channel
- `slack_addMembers` - Add members to channel
- `slack_readHistory` - Read channel history for context

**Rationale**: Main agent only needs Slack communication tools. All specialized work is delegated to sub-agents.

---

### 2. **Query Handler Sub-Agent**
**Role**: Answer questions, provide information, make recommendations

**Tools** (Read-Only):
- `searchDocuments` - Search project documentation (RAG)
- `listProjectMembers` - Get team info, skills, experience
- `listTasks` - View current tasks and status (READ ONLY)
- `getTaskHistory` - View completed tasks (READ ONLY)

**Rationale**: 
- Needs comprehensive read access to answer any query
- Can see tasks to answer "what's the status?" questions
- Can see team to answer "who should work on X?" questions
- Can search docs for project knowledge
- **NO WRITE OPERATIONS** - only information gathering

**Example Queries**:
- "What tasks are in progress?"
- "Who is working on authentication?"
- "What does the project do?"
- "Who should handle the frontend work?"

---

### 3. **Task Allocator Sub-Agent**
**Role**: Create, update, and manage tasks

**Tools**:
- `listTasks` - View tasks for context
- `createTask` - Create new tasks (auto-creates GitHub issue + Slack notification)
- `updateTask` - Update task status, hours, notes
- `getTaskHistory` - View completed tasks
- `listProjectMembers` - **CRITICAL**: Needed for intelligent task assignment
- `getTaskReport` - **NEW**: Get workload distribution for smart allocation
- `getUserPerformance` - **NEW**: Check user capacity before assignment

**Rationale**:
- Needs team data to make intelligent assignment decisions
- Needs workload visibility to avoid overloading team members
- Needs performance data to assign based on capacity
- Can create and update tasks
- Can view task history for context

**Example Operations**:
- "Create a task for authentication and assign to the best person"
- "Update task status to completed"
- "Who has capacity for a new task?"

---

### 4. **Report Generator Sub-Agent**
**Role**: Generate comprehensive reports, analyze metrics, provide insights

**Tools**:
- `searchDocuments` - Access project documentation
- `listTasks` - **NEW**: Get current task data for reports
- `getTaskReport` - **NEW**: Get comprehensive task metrics
- `getUserPerformance` - **NEW**: Get individual performance data
- `getTaskHistory` - **NEW**: Get historical completion data
- `listProjectMembers` - **NEW**: Get team composition for reports

**Rationale**:
- Needs comprehensive READ access to all data sources
- Can generate reports on project status, team performance, task metrics
- Can analyze trends and provide insights
- **NO WRITE OPERATIONS** - only analysis and reporting

**Example Reports**:
- "Generate a project status report"
- "Show team performance metrics"
- "What's our completion rate?"
- "Analyze workload distribution"

---

## Tool Distribution Summary

| Tool | Deep Agent | Query Handler | Task Allocator | Report Generator |
|------|-----------|---------------|----------------|------------------|
| **Slack Tools** | | | | |
| `slack_sendMessage` | ✅ | ❌ | ❌ | ❌ |
| `slack_addMembers` | ✅ | ❌ | ❌ | ❌ |
| `slack_readHistory` | ✅ | ❌ | ❌ | ❌ |
| **Documentation** | | | | |
| `searchDocuments` | ❌ | ✅ | ❌ | ✅ |
| **Team Data** | | | | |
| `listProjectMembers` | ❌ | ✅ | ✅ | ✅ |
| **Task Operations** | | | | |
| `listTasks` | ❌ | ✅ (read) | ✅ | ✅ (read) |
| `createTask` | ❌ | ❌ | ✅ | ❌ |
| `updateTask` | ❌ | ❌ | ✅ | ❌ |
| `getTaskHistory` | ❌ | ✅ (read) | ✅ | ✅ (read) |
| **Analytics** | | | | |
| `getTaskReport` | ❌ | ❌ | ✅ | ✅ |
| `getUserPerformance` | ❌ | ❌ | ✅ | ✅ |

---

## Key Improvements

### 1. **Query Handler Gets Task Visibility**
**Before**: Could only search docs and list team members
**After**: Can also view tasks and history to answer status queries
**Benefit**: Can answer "What's the status of X?" without delegating

### 2. **Task Allocator Gets Team Intelligence**
**Before**: Could create tasks but had no team/workload data
**After**: Has full team visibility, workload reports, and performance metrics
**Benefit**: Makes intelligent assignments based on skills, capacity, and performance

### 3. **Report Generator Gets Full Read Access**
**Before**: Only had searchDocuments
**After**: Has read access to all data sources (tasks, team, performance, history)
**Benefit**: Can generate comprehensive reports with real data

### 4. **Clear Separation of Concerns**
- **Deep Agent**: Communication only
- **Query Handler**: Read-only information provider
- **Task Allocator**: Task CRUD + team intelligence for smart assignment
- **Report Generator**: Read-only analytics and reporting

---

## Implementation Changes Needed

### 1. Update `agent.service.ts`

```typescript
// Query Handler - Add task read tools
const query_subagent = {
    name: "query-handler",
    description: "Specialized agent for answering questions with read access to all data",
    runnable: createAgent({
        model: model,
        tools: [
            toolsDict.searchDocumentsTool,
            toolsDict.listProjectMembersTool,
            toolsDict.listTasksTool,        // NEW
            toolsDict.getTaskHistoryTool,   // NEW
        ],
        systemPrompt: QueryHandlerPrompt(channel),
        store: this.store,
    })
};

// Task Allocator - Add team intelligence tools
const task_allocator_subagent = {
    name: "task-allocator",
    description: "Specialized agent for task management with team intelligence",
    runnable: createAgent({
        model: model,
        tools: [
            ...toolsDict.taskTools,              // listTasks, createTask, updateTask, getTaskHistory
            toolsDict.listProjectMembersTool,    // NEW
            toolsDict.getTaskReportTool,         // NEW
            toolsDict.getUserPerformanceTool,    // NEW
        ],
        systemPrompt: TaskAllocatorPrompt(channel),
        store: this.store,
    })
};

// Report Generator - Add comprehensive read access
const report_subagent = {
    name: "report-generator",
    description: "Specialized agent for comprehensive reporting and analytics",
    runnable: createAgent({
        model: model,
        tools: [
            toolsDict.searchDocumentsTool,
            toolsDict.listProjectMembersTool,    // NEW
            toolsDict.listTasksTool,             // NEW
            toolsDict.getTaskHistoryTool,        // NEW
            toolsDict.getTaskReportTool,         // NEW
            toolsDict.getUserPerformanceTool,    // NEW
        ],
        systemPrompt: ReportGeneratorPrompt(channel),
        store: this.store,
    })
};
```

### 2. Update `agent.tools.service.ts`

```typescript
async LoadTools(channel: string) {
    const stored = await GitCredsModel.findOne({ channelId: channel });
    const cred: Credentials = {
        token: stored?.token ?? process.env.GITHUB_TOKEN ?? "",
        owner: stored?.owner ?? process.env.GITHUB_OWNER ?? "",
        repo:  stored?.repo  ?? process.env.GITHUB_REPO  ?? "",
    };

    // Separate tools by category for granular allocation
    const taskTools = this.getTaskTools(channel, cred);
    
    return {
        // Slack tools (Deep Agent only)
        slackTools: [...this.getSlackTools(channel)],
        
        // Documentation (Query Handler, Report Generator)
        searchDocumentsTool: this.getSearchDocumentsTool(channel),
        
        // Team data (Query Handler, Task Allocator, Report Generator)
        listProjectMembersTool: this.getListProjectMembersTool(channel),
        
        // Task read tools (Query Handler, Report Generator)
        listTasksTool: taskTools[0],           // listTasks
        getTaskHistoryTool: taskTools[3],      // getTaskHistory
        
        // Task write tools (Task Allocator only)
        createTaskTool: taskTools[1],          // createTask
        updateTaskTool: taskTools[2],          // updateTask
        
        // Analytics tools (Task Allocator, Report Generator)
        getTaskReportTool: taskTools[4],       // getTaskReport (from line 531)
        getUserPerformanceTool: taskTools[5],  // getUserPerformance (from line 633)
        
        // All task tools together (for backward compatibility)
        taskTools: taskTools,
    };
}
```

### 3. Update Tool Return in `getTaskTools()`

```typescript
getTaskTools(channel: string, cred: Credentials) {
    // ... existing tool definitions ...
    
    return [
        listTasksTool,           // 0 - READ
        createTaskTool,          // 1 - WRITE
        updateTaskTool,          // 2 - WRITE
        getTaskHistoryTool,      // 3 - READ
        getTaskReportTool,       // 4 - ANALYTICS (already exists at line 531)
        getUserPerformanceTool,  // 5 - ANALYTICS (already exists at line 633)
    ];
}
```

---

## Benefits of This Allocation

### 1. **Efficiency**
- Each agent has exactly what it needs, no more, no less
- Reduces tool invocation overhead
- Clearer agent responsibilities

### 2. **Intelligence**
- Task Allocator can make smart assignments based on team data
- Query Handler can answer status questions without delegation
- Report Generator can create comprehensive reports

### 3. **Separation of Concerns**
- Clear read vs write boundaries
- Query Handler and Report Generator are read-only
- Only Task Allocator can modify tasks
- Only Deep Agent handles Slack communication

### 4. **Scalability**
- Easy to add new specialized agents
- Clear tool ownership
- Minimal tool overlap

---

## Migration Path

1. ✅ Update `agent.service.ts` with new tool allocations
2. ✅ Update `agent.tools.service.ts` to return tools separately
3. ✅ Update sub-agent prompts to reflect new capabilities
4. ✅ Test each agent with their new tool set
5. ✅ Monitor for any missing functionality
6. ✅ Adjust based on real-world usage

---

## Notes

- **getTaskReport** and **getUserPerformance** tools already exist in the codebase (lines 531 and 633)
- They were previously returned in the task tools array but not exposed individually
- This optimization makes them available to Report Generator and Task Allocator
- No new tools need to be created, just reorganized allocation
