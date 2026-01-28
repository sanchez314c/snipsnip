# SnipSnip Technical Architecture

**Version**: 0.1.0-pre-alpha
**Last Updated**: 2026-02-15
**Target**: Developers implementing or extending SnipSnip

---

## Table of Contents

1. [System Overview](#1-system-overview)
2. [Claude Code Internals](#2-claude-code-internals)
3. [Phase 1: API Proxy Architecture](#3-phase-1-api-proxy-architecture)
4. [Pruning Pipeline Architecture](#4-pruning-pipeline-architecture)
5. [Phase 2: Session Janitor Architecture](#5-phase-2-session-janitor-architecture)
6. [Configuration System](#6-configuration-system)
7. [Module Structure](#7-module-structure)
8. [Security Considerations](#8-security-considerations)
9. [Failure Modes and Recovery](#9-failure-modes-and-recovery)
10. [Future Enhancements](#10-future-enhancements)

---

## 1. System Overview

SnipSnip is a real-time context window optimizer for Claude Code, Anthropic's official CLI tool. It operates as an intelligent middleware layer between Claude Code and the Anthropic API, transparently reducing token consumption while preserving semantic density.

### 1.1 Two-Phase Architecture

The system operates in two independent but complementary modes:

**Phase 1: API Proxy**
- Real-time interception of HTTP requests to Anthropic API
- Intercepts `/v1/messages` POST requests before they reach the upstream
- Compresses the messages array in-flight using configurable strategies
- Transparent to Claude Code (uses standard `ANTHROPIC_BASE_URL` env var)
- Active during live session, does NOT modify persistent storage

**Phase 2: Session Janitor**
- PostToolUse hook that runs after each tool execution
- Reads session JSONL file from disk, applies pruning pipeline, writes back atomically
- Only affects resumed sessions (`--resume` flag loads pruned context)
- Operates asynchronously, backgrounded by Claude Code's hook system
- Active even when proxy is not running

### 1.2 Design Principles

1. **Transparency**: Claude Code should require zero modifications to work with SnipSnip
2. **Reversibility**: All pruning decisions can be audited and rolled back
3. **Safety**: Never corrupt session files, never lose API responses, never break streaming
4. **Performance**: Pruning latency must be imperceptible (<100ms for typical requests)
5. **Configurability**: Users control aggressiveness, strategy selection, and preservation rules

### 1.3 Token Budget Philosophy

SnipSnip targets a configurable token budget (default: 180k for Claude Opus 4.6's 200k window). The budget includes safety margin for:
- System messages and initial context
- Protected recent turns (last 5 by default)
- Response generation headroom
- Future user messages

The pruning pipeline runs iteratively, increasing aggressiveness until the budget is satisfied or maximum aggressiveness is reached.

---

## 2. Claude Code Internals

This section documents the Claude Code implementation details discovered through reverse engineering. These are undocumented behaviors and may change in future versions.

### 2.1 Session Storage Format

**Location**: `~/.claude/projects/<encoded-project-path>/<session-id>.jsonl`

- `<encoded-project-path>`: Base64-URL-safe encoding of absolute project path
- `<session-id>`: UUID v4 generated when session starts
- File format: JSONL (newline-delimited JSON), one JSON object per line

**Entry Types**:

```json
// User message entry
{
  "type": "user",
  "message": {
    "role": "user",
    "content": [
      { "type": "text", "text": "Fix the authentication bug" }
    ]
  },
  "sessionId": "550e8400-e29b-41d4-a716-446655440000",
  "timestamp": "2026-02-15T18:30:00.123Z",
  "uuid": "660e8400-e29b-41d4-a716-446655440000",
  "parentUuid": "550e8400-e29b-41d4-a716-446655440000",
  "cwd": "/home/user/project",
  "version": "2.1.5"
}

// Assistant message entry with tool use
{
  "type": "assistant",
  "message": {
    "role": "assistant",
    "content": [
      { "type": "text", "text": "Analyzing the authentication code..." },
      {
        "type": "tool_use",
        "id": "toolu_01A2B3C4D5E6F7G8H9I0J1K2",
        "name": "Read",
        "input": {
          "file_path": "/home/user/project/src/auth.ts"
        }
      }
    ]
  },
  "sessionId": "550e8400-e29b-41d4-a716-446655440000",
  "timestamp": "2026-02-15T18:30:05.456Z",
  "uuid": "770e8400-e29b-41d4-a716-446655440000",
  "parentUuid": "660e8400-e29b-41d4-a716-446655440000",
  "cwd": "/home/user/project",
  "version": "2.1.5"
}

// User message entry with tool result
{
  "type": "user",
  "message": {
    "role": "user",
    "content": [
      {
        "type": "tool_result",
        "tool_use_id": "toolu_01A2B3C4D5E6F7G8H9I0J1K2",
        "content": "     1→import { verify } from 'jsonwebtoken';\n     2→\n     3→export function authenticate(token: string) {\n..."
      }
    ]
  },
  "sessionId": "550e8400-e29b-41d4-a716-446655440000",
  "timestamp": "2026-02-15T18:30:06.789Z",
  "uuid": "880e8400-e29b-41d4-a716-446655440000",
  "parentUuid": "770e8400-e29b-41d4-a716-446655440000",
  "cwd": "/home/user/project",
  "version": "2.1.5"
}

// File history snapshot entry (special type)
{
  "type": "file-history-snapshot",
  "files": [
    {
      "path": "/home/user/project/src/auth.ts",
      "lastModified": "2026-02-15T18:29:00.000Z",
      "hash": "sha256:abc123..."
    }
  ],
  "sessionId": "550e8400-e29b-41d4-a716-446655440000",
  "timestamp": "2026-02-15T18:30:00.000Z",
  "uuid": "990e8400-e29b-41d4-a716-446655440000",
  "parentUuid": null
}
```

**Key Observations**:
- Each entry is a standalone JSON object (not part of a JSON array)
- Entries form a linked list via `parentUuid` references
- `file-history-snapshot` entries track file modifications for change detection
- Tool results appear in separate user messages, not embedded in assistant messages

### 2.2 Context Window Behavior

**During Active Session**:
- Claude Code maintains conversation state IN MEMORY
- JSONL file is appended to with each turn but NOT read back
- Modifying the JSONL file during an active session has NO EFFECT on context
- Only the in-memory message array is sent to the API

**On Session Resume (`--resume <session-id>`)**:
- JSONL file is read from disk line-by-line
- Messages are reconstructed from entries
- The reconstructed messages array becomes the initial context
- This is where Phase 2 (Session Janitor) pruning takes effect

**On Manual Compaction (`/compact` command)**:
- PreCompact hook fires (receives session metadata via stdin)
- Claude Code invokes an internal LLM call to summarize the session
- Markdown export is written to `~/.claude/projects/<project>/session-exports/<session-id>.md`
- JSONL file is truncated and replaced with compacted version
- Compaction is lossy and irreversible (unless backups exist)

### 2.3 Hook System

Claude Code supports custom hooks configured in `~/.claude/settings.json`:

```json
{
  "hooks": {
    "PreCompact": "/path/to/pre-compact-hook.sh",
    "PostToolUse": {
      "Read": "/path/to/post-read-hook.sh",
      "Write": "/path/to/post-write-hook.sh",
      "Bash": "/path/to/post-bash-hook.sh",
      "Grep": "/path/to/post-grep-hook.sh",
      "Glob": "/path/to/post-glob-hook.sh"
    }
  }
}
```

**Hook Invocation**:
- Hooks receive JSON via stdin
- Hooks are executed asynchronously (backgrounded with `&`)
- Exit code is ignored (hooks cannot block Claude Code execution)
- Stdout/stderr from hooks are not captured

**PostToolUse Hook Input Schema**:

```json
{
  "session_id": "550e8400-e29b-41d4-a716-446655440000",
  "trigger": "tool_use",
  "cwd": "/home/user/project",
  "transcript_path": "/home/user/.claude/projects/L2hvbWUvdXNlci9wcm9qZWN0/550e8400-e29b-41d4-a716-446655440000.jsonl",
  "tool_name": "Read",
  "tool_input": {
    "file_path": "/home/user/project/src/auth.ts"
  }
}
```

**PreCompact Hook Input Schema**:

```json
{
  "session_id": "550e8400-e29b-41d4-a716-446655440000",
  "trigger": "pre_compact",
  "cwd": "/home/user/project",
  "transcript_path": "/home/user/.claude/projects/L2hvbWUvdXNlci9wcm9qZWN0/550e8400-e29b-41d4-a716-446655440000.jsonl"
}
```

### 2.4 File Locking

Claude Code uses flock-based locking to prevent concurrent modification of session files.

**Lock File Location**: `~/.claude/tasks/<task-id>/.lock`

- Task IDs are separate from session IDs (used for parallel tool execution)
- Locks are advisory (not enforced by the kernel)
- SnipSnip's Session Janitor MUST check for locks before writing

**Lock Check Strategy**:

```bash
# Check if any locks exist for this session
LOCK_DIR="$HOME/.claude/tasks"
if find "$LOCK_DIR" -name ".lock" -type f 2>/dev/null | grep -q .; then
  # Locks exist, skip pruning this cycle
  exit 0
fi
```

### 2.5 API Request Flow

When Claude Code sends a request to the Anthropic API:

1. Assemble messages array from in-memory conversation state
2. Add system message with current datetime, working directory, git status, etc.
3. Add tool definitions (Read, Write, Edit, Bash, Grep, Glob, Task, etc.)
4. Serialize to JSON with headers:
   - `Authorization: Bearer $ANTHROPIC_API_KEY`
   - `anthropic-version: 2023-06-01`
   - `content-type: application/json`
   - `anthropic-beta: prompt-caching-2024-07-31` (if caching enabled)
5. POST to `$ANTHROPIC_BASE_URL/v1/messages` (defaults to `https://api.anthropic.com`)
6. Handle streaming response (SSE) or non-streaming JSON response
7. Append assistant's response to in-memory conversation state
8. Write new JSONL entry to session file

**SnipSnip's Interception Point**: Between steps 4 and 5, the proxy intercepts the POST request, prunes the messages array, and forwards to upstream.

---

## 3. Phase 1: API Proxy Architecture

The API proxy is the primary mechanism for real-time context optimization. It operates as an HTTP/HTTPS server that forwards requests to the Anthropic API after pruning.

### 3.1 Request Flow Diagram

```
┌─────────────────┐
│  Claude Code    │
│     CLI         │
└────────┬────────┘
         │ POST /v1/messages
         │ Authorization: Bearer sk-ant-...
         │ {
         │   "model": "claude-opus-4-6",
         │   "messages": [...],  ← 200k tokens
         │   "stream": true,
         │   ...
         │ }
         ↓
┌─────────────────────────────────────────────────────────┐
│  snipsnip Proxy (localhost:7847)                       │
│                                                          │
│  1. Parse request body (buffer full POST)               │
│  2. Extract messages array                              │
│  3. Estimate token count: ~200k tokens                  │
│  4. Run pruning pipeline:                               │
│     - DeduplicateFileReads                              │
│     - RemoveFailedAttempts                              │
│     - CompressToolResults                               │
│     - TruncateBashOutput                                │
│     - SummarizeFileContents (heuristic or LLM)          │
│     - CollapseSubAgentOutputs                           │
│     - ProtectRecentTurns (last 5)                       │
│     - TokenBudgetEnforcer (target: 180k)                │
│  5. Re-estimate token count: ~90k tokens (55% savings)  │
│  6. Reconstruct request with pruned messages            │
│  7. Log pruning stats to ~/.config/snipsnip/logs/      │
│                                                          │
└────────┬────────────────────────────────────────────────┘
         │ POST /v1/messages
         │ Authorization: Bearer sk-ant-...
         │ {
         │   "model": "claude-opus-4-6",
         │   "messages": [...],  ← 90k tokens (pruned)
         │   "stream": true,
         │   ...
         │ }
         ↓
┌─────────────────┐
│  Anthropic API  │
│  api.anthropic  │
│      .com       │
└────────┬────────┘
         │ HTTP 200 (SSE stream)
         │ event: message_start
         │ data: {"type":"message_start",...}
         │
         │ event: content_block_delta
         │ data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"Analyzing..."}}
         │ ...
         ↓
┌─────────────────────────────────────────────────────────┐
│  snipsnip Proxy (passthrough mode)                     │
│                                                          │
│  1. Stream upstream response directly to client         │
│  2. No modification of response content                 │
│  3. Preserve all SSE events and data                    │
│  4. Handle backpressure correctly                       │
│                                                          │
└────────┬────────────────────────────────────────────────┘
         │ HTTP 200 (SSE stream, unmodified)
         ↓
┌─────────────────┐
│  Claude Code    │
│     CLI         │
└─────────────────┘
```

### 3.2 Proxy Server Module

**Implementation**: `src/proxy/server.ts`

**Responsibilities**:
- Listen on localhost only (security: no external access)
- Handle `/v1/messages` POST requests (prune and forward)
- Pass through all other requests unmodified (e.g., `/v1/complete`, health checks)
- Support both HTTP and HTTPS (configurable)
- Graceful shutdown on SIGINT/SIGTERM

**Server Initialization**:

```typescript
import http from 'node:http';
import https from 'node:https';

interface ProxyServerConfig {
  port: number;
  upstreamUrl: string; // https://api.anthropic.com
  enableHttps: boolean;
  sslCert?: string;
  sslKey?: string;
}

class ProxyServer {
  private server: http.Server | https.Server;

  constructor(private config: ProxyServerConfig) {
    if (config.enableHttps) {
      // HTTPS server for testing secure connections
      this.server = https.createServer({
        cert: fs.readFileSync(config.sslCert!),
        key: fs.readFileSync(config.sslKey!)
      }, this.handleRequest.bind(this));
    } else {
      // HTTP server (default)
      this.server = http.createServer(this.handleRequest.bind(this));
    }
  }

  async start(): Promise<void> {
    this.server.listen(this.config.port, 'localhost', () => {
      console.log(`snipsnip proxy listening on http://localhost:${this.config.port}`);
      console.log(`Forwarding to: ${this.config.upstreamUrl}`);
    });
  }

  async stop(): Promise<void> {
    return new Promise((resolve) => {
      this.server.close(() => resolve());
    });
  }

  private async handleRequest(
    req: http.IncomingMessage,
    res: http.ServerResponse
  ): Promise<void> {
    // Intercept /v1/messages, pass through everything else
    if (req.method === 'POST' && req.url === '/v1/messages') {
      await this.handleMessagesRequest(req, res);
    } else {
      await this.passthroughRequest(req, res);
    }
  }
}
```

### 3.3 Request Interception

**Implementation**: `src/proxy/interceptor.ts`

**Responsibilities**:
- Buffer incoming POST body (JSON)
- Parse and validate request structure
- Extract messages array
- Invoke pruning pipeline
- Reconstruct request with pruned messages
- Forward to upstream

**Interception Flow**:

```typescript
interface AnthropicMessagesRequest {
  model: string;
  messages: Message[];
  max_tokens?: number;
  temperature?: number;
  stream?: boolean;
  system?: string | SystemMessage[];
  tools?: Tool[];
  [key: string]: unknown;
}

async function handleMessagesRequest(
  req: http.IncomingMessage,
  res: http.ServerResponse
): Promise<void> {
  // Step 1: Buffer full request body
  const body = await bufferRequestBody(req);

  // Step 2: Parse JSON
  let request: AnthropicMessagesRequest;
  try {
    request = JSON.parse(body);
  } catch (err) {
    res.writeHead(400, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Invalid JSON' }));
    return;
  }

  // Step 3: Estimate token count BEFORE pruning
  const tokensBefore = estimateTokenCount(request.messages);

  // Step 4: Run pruning pipeline
  const prunedMessages = await pruningPipeline.run(
    request.messages,
    {
      aggressiveness: config.pruning.aggressiveness,
      tokenBudget: config.pruning.tokenBudget,
      preserveLastNTurns: config.pruning.preserveLastNTurns
    }
  );

  // Step 5: Estimate token count AFTER pruning
  const tokensAfter = estimateTokenCount(prunedMessages);

  // Step 6: Log pruning stats
  logger.info('Pruning complete', {
    tokensBefore,
    tokensAfter,
    reductionPercent: ((tokensBefore - tokensAfter) / tokensBefore * 100).toFixed(1)
  });

  // Step 7: Reconstruct request
  const prunedRequest = {
    ...request,
    messages: prunedMessages
  };

  // Step 8: Forward to upstream
  await forwardToUpstream(req, res, prunedRequest);
}

function bufferRequestBody(req: http.IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}
```

### 3.4 Streaming Response Handling

**Implementation**: `src/proxy/stream-passthrough.ts`

**Responsibilities**:
- Forward request to upstream API
- Pipe streaming response back to client
- Handle SSE (Server-Sent Events) format correctly
- Preserve headers, status codes, and error responses
- Handle backpressure (pause/resume streams)

**Streaming Flow**:

```typescript
import https from 'node:https';
import { URL } from 'node:url';

async function forwardToUpstream(
  clientReq: http.IncomingMessage,
  clientRes: http.ServerResponse,
  prunedRequest: AnthropicMessagesRequest
): Promise<void> {
  const upstreamUrl = new URL(config.proxy.upstreamUrl);

  // Prepare upstream request options
  const requestOptions: https.RequestOptions = {
    hostname: upstreamUrl.hostname,
    port: upstreamUrl.port || 443,
    path: '/v1/messages',
    method: 'POST',
    headers: {
      // Forward all headers from client
      ...clientReq.headers,
      // Override Content-Length (body size changed after pruning)
      'content-length': Buffer.byteLength(JSON.stringify(prunedRequest)),
      // Ensure host header points to upstream
      'host': upstreamUrl.hostname
    }
  };

  // Create upstream request
  const upstreamReq = https.request(requestOptions, (upstreamRes) => {
    // Forward status code and headers to client
    clientRes.writeHead(upstreamRes.statusCode!, upstreamRes.headers);

    // Pipe upstream response to client (handles backpressure automatically)
    upstreamRes.pipe(clientRes);

    // Error handling
    upstreamRes.on('error', (err) => {
      logger.error('Upstream response error', err);
      if (!clientRes.headersSent) {
        clientRes.writeHead(502, { 'Content-Type': 'application/json' });
        clientRes.end(JSON.stringify({ error: 'Bad Gateway' }));
      } else {
        clientRes.end();
      }
    });
  });

  // Error handling for upstream request
  upstreamReq.on('error', (err) => {
    logger.error('Upstream request error', err);
    if (!clientRes.headersSent) {
      clientRes.writeHead(502, { 'Content-Type': 'application/json' });
      clientRes.end(JSON.stringify({ error: 'Bad Gateway' }));
    }
  });

  // Send pruned request body to upstream
  upstreamReq.write(JSON.stringify(prunedRequest));
  upstreamReq.end();
}
```

**SSE Format Handling**:

Anthropic API uses Server-Sent Events for streaming responses:

```
event: message_start
data: {"type":"message_start","message":{"id":"msg_01...",...}}

event: content_block_start
data: {"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}}

event: content_block_delta
data: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"Analyzing"}}

event: content_block_delta
data: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":" the authentication"}}

...

event: message_delta
data: {"type":"message_delta","delta":{"stop_reason":"end_turn"},"usage":{"output_tokens":1543}}

event: message_stop
data: {"type":"message_stop"}
```

The proxy MUST NOT parse or modify these events. Simply pipe the stream through.

### 3.5 Token Estimation

**Implementation**: `src/pruning/token-estimator.ts`

Claude uses a proprietary tokenizer (not tiktoken). We cannot get exact token counts without calling the Anthropic API, which is expensive and defeats the purpose. Instead, use character-based heuristics.

**Estimation Strategy**:

```typescript
interface TokenEstimate {
  tokens: number;
  confidence: 'low' | 'medium' | 'high';
}

function estimateTokenCount(messages: Message[]): number {
  let totalChars = 0;

  for (const message of messages) {
    for (const block of message.content) {
      if (block.type === 'text') {
        totalChars += block.text.length;
      } else if (block.type === 'tool_use') {
        // Tool use JSON is compact, estimate conservatively
        totalChars += JSON.stringify(block.input).length;
      } else if (block.type === 'tool_result') {
        // Tool results can be verbose
        totalChars += (block.content as string).length;
      }
    }
  }

  // Heuristic: 1 token ≈ 4 characters for English text
  // Use 3.5 to be conservative (overestimate tokens)
  return Math.ceil(totalChars / 3.5);
}

function estimateTokenCountDetailed(messages: Message[]): TokenEstimate {
  let totalChars = 0;
  let codeChars = 0;
  let jsonChars = 0;

  for (const message of messages) {
    for (const block of message.content) {
      if (block.type === 'text') {
        totalChars += block.text.length;
      } else if (block.type === 'tool_use') {
        const json = JSON.stringify(block.input);
        jsonChars += json.length;
        totalChars += json.length;
      } else if (block.type === 'tool_result') {
        const content = block.content as string;
        totalChars += content.length;
        // Detect code content (Read tool results)
        if (content.includes('→')) {
          codeChars += content.length;
        }
      }
    }
  }

  // Different content types have different token densities
  // Code: ~3.0 chars/token (more compact)
  // JSON: ~4.0 chars/token
  // Prose: ~4.5 chars/token
  const codeTokens = Math.ceil(codeChars / 3.0);
  const jsonTokens = Math.ceil(jsonChars / 4.0);
  const proseTokens = Math.ceil((totalChars - codeChars - jsonChars) / 4.5);

  return {
    tokens: codeTokens + jsonTokens + proseTokens,
    confidence: 'medium' // Character-based heuristics are reasonably accurate
  };
}
```

---

## 4. Pruning Pipeline Architecture

The pruning pipeline is a sequence of stages that transform the messages array. Each stage implements a specific compression strategy. Stages run in order, with each stage receiving the output of the previous stage.

### 4.1 Pipeline Orchestration

**Implementation**: `src/pruning/pipeline.ts`

```typescript
interface PruningStage {
  name: string;
  run(messages: Message[], context: PruningContext): Promise<Message[]>;
}

interface PruningContext {
  aggressiveness: 'conservative' | 'moderate' | 'aggressive' | 'extreme';
  tokenBudget: number;
  preserveLastNTurns: number;
  config: Config;
}

class PruningPipeline {
  private stages: PruningStage[] = [
    new DeduplicateFileReadsStage(),
    new RemoveFailedAttemptsStage(),
    new CompressToolResultsStage(),
    new TruncateBashOutputStage(),
    new SummarizeFileContentsStage(),
    new CollapseSubAgentOutputsStage(),
    new ProtectRecentTurnsStage(),
    new TokenBudgetEnforcerStage()
  ];

  async run(messages: Message[], context: PruningContext): Promise<Message[]> {
    let currentMessages = messages;

    for (const stage of this.stages) {
      const before = estimateTokenCount(currentMessages);
      currentMessages = await stage.run(currentMessages, context);
      const after = estimateTokenCount(currentMessages);

      logger.debug(`Stage ${stage.name} complete`, {
        tokensBefore: before,
        tokensAfter: after,
        reduction: before - after
      });
    }

    return currentMessages;
  }
}
```

### 4.2 Stage: DeduplicateFileReads

**Implementation**: `src/pruning/stages/deduplicate-reads.ts`

**Strategy**: When the same file is read multiple times, keep only the LAST read. Remove both the tool_use and tool_result for older reads.

**Algorithm**:

```typescript
class DeduplicateFileReadsStage implements PruningStage {
  name = 'DeduplicateFileReads';

  async run(messages: Message[], context: PruningContext): Promise<Message[]> {
    // Build map of file paths to their read locations
    const fileReads = new Map<string, Array<{
      messageIndex: number;
      blockIndex: number;
      toolUseId: string;
    }>>();

    // Scan for Read tool uses
    for (let i = 0; i < messages.length; i++) {
      const message = messages[i];
      if (message.role !== 'assistant') continue;

      for (let j = 0; j < message.content.length; j++) {
        const block = message.content[j];
        if (block.type === 'tool_use' && block.name === 'Read') {
          const filePath = block.input.file_path;
          if (!fileReads.has(filePath)) {
            fileReads.set(filePath, []);
          }
          fileReads.get(filePath)!.push({
            messageIndex: i,
            blockIndex: j,
            toolUseId: block.id
          });
        }
      }
    }

    // Identify duplicates (keep only the last read per file)
    const toolUseIdsToRemove = new Set<string>();
    for (const [filePath, reads] of fileReads.entries()) {
      if (reads.length > 1) {
        // Remove all but the last read
        for (let i = 0; i < reads.length - 1; i++) {
          toolUseIdsToRemove.add(reads[i].toolUseId);
        }
      }
    }

    // Remove tool_use blocks and their corresponding tool_result blocks
    const filteredMessages = messages.map(message => {
      const filteredContent = message.content.filter(block => {
        if (block.type === 'tool_use' && toolUseIdsToRemove.has(block.id)) {
          return false; // Remove this tool_use
        }
        if (block.type === 'tool_result' && toolUseIdsToRemove.has(block.tool_use_id)) {
          return false; // Remove this tool_result
        }
        return true;
      });

      return {
        ...message,
        content: filteredContent
      };
    }).filter(message => message.content.length > 0); // Remove empty messages

    return filteredMessages;
  }
}
```

### 4.3 Stage: RemoveFailedAttempts

**Implementation**: `src/pruning/stages/remove-failed.ts`

**Strategy**: Remove tool_use and tool_result blocks for failed attempts if a subsequent successful attempt exists. Be careful not to remove informational errors.

**Algorithm**:

```typescript
class RemoveFailedAttemptsStage implements PruningStage {
  name = 'RemoveFailedAttempts';

  async run(messages: Message[], context: PruningContext): Promise<Message[]> {
    // Identify failed tool results
    const failedToolUseIds = new Set<string>();
    const successfulOperations = new Map<string, string>(); // operation signature -> tool_use_id

    for (const message of messages) {
      for (const block of message.content) {
        if (block.type === 'tool_result') {
          const content = block.content as string;
          const isFailed = this.isFailedResult(content);

          if (isFailed) {
            failedToolUseIds.add(block.tool_use_id);
          } else {
            // Track successful operations
            const signature = this.getOperationSignature(messages, block.tool_use_id);
            if (signature) {
              successfulOperations.set(signature, block.tool_use_id);
            }
          }
        }
      }
    }

    // Only remove failed attempts if a successful version exists
    const toolUseIdsToRemove = new Set<string>();
    for (const failedId of failedToolUseIds) {
      const signature = this.getOperationSignature(messages, failedId);
      if (signature && successfulOperations.has(signature)) {
        toolUseIdsToRemove.add(failedId);
      }
    }

    // Filter messages
    return messages.map(message => ({
      ...message,
      content: message.content.filter(block => {
        if (block.type === 'tool_use' && toolUseIdsToRemove.has(block.id)) {
          return false;
        }
        if (block.type === 'tool_result' && toolUseIdsToRemove.has(block.tool_use_id)) {
          return false;
        }
        return true;
      })
    })).filter(message => message.content.length > 0);
  }

  private isFailedResult(content: string): boolean {
    // Heuristics for detecting failures
    return (
      content.includes('error:') ||
      content.includes('Error:') ||
      content.includes('command failed') ||
      content.includes('exit code') && !content.includes('exit code 0') ||
      content.includes('No such file or directory') ||
      content.includes('Permission denied')
    );
  }

  private getOperationSignature(messages: Message[], toolUseId: string): string | null {
    // Find the tool_use block and create a signature
    for (const message of messages) {
      for (const block of message.content) {
        if (block.type === 'tool_use' && block.id === toolUseId) {
          // Signature: tool_name + normalized input
          return `${block.name}:${JSON.stringify(block.input)}`;
        }
      }
    }
    return null;
  }
}
```

### 4.4 Stage: CompressToolResults

**Implementation**: `src/pruning/stages/compress-results.ts`

**Strategy**: Compress verbose tool results based on tool type. For Grep/Glob: keep file paths only. For Read: keep first N lines plus truncation marker.

**Algorithm**:

```typescript
class CompressToolResultsStage implements PruningStage {
  name = 'CompressToolResults';

  async run(messages: Message[], context: PruningContext): Promise<Message[]> {
    const keepLines = this.getKeepLines(context.aggressiveness);

    return messages.map(message => ({
      ...message,
      content: message.content.map(block => {
        if (block.type !== 'tool_result') return block;

        const toolUse = this.findToolUse(messages, block.tool_use_id);
        if (!toolUse) return block;

        const content = block.content as string;

        switch (toolUse.name) {
          case 'Grep':
          case 'Glob':
            return this.compressSearchResult(block, content);

          case 'Read':
            return this.compressFileRead(block, content, keepLines);

          default:
            return block;
        }
      })
    }));
  }

  private compressSearchResult(block: ToolResultBlock, content: string): ToolResultBlock {
    // Extract file paths from search results
    const lines = content.split('\n');
    const filePaths = lines
      .filter(line => line.includes('/'))
      .map(line => line.split(':')[0])
      .filter((path, index, self) => self.indexOf(path) === index); // deduplicate

    return {
      ...block,
      content: `[Compressed search results]\nFiles: ${filePaths.length}\n${filePaths.join('\n')}`
    };
  }

  private compressFileRead(block: ToolResultBlock, content: string, keepLines: number): ToolResultBlock {
    const lines = content.split('\n');

    if (lines.length <= keepLines) {
      return block; // No compression needed
    }

    const kept = lines.slice(0, keepLines);
    const truncatedCount = lines.length - keepLines;

    return {
      ...block,
      content: `${kept.join('\n')}\n... [${truncatedCount} lines truncated]`
    };
  }

  private getKeepLines(aggressiveness: string): number {
    switch (aggressiveness) {
      case 'conservative': return 50;
      case 'moderate': return 20;
      case 'aggressive': return 10;
      case 'extreme': return 5;
      default: return 20;
    }
  }

  private findToolUse(messages: Message[], toolUseId: string): ToolUseBlock | null {
    for (const message of messages) {
      for (const block of message.content) {
        if (block.type === 'tool_use' && block.id === toolUseId) {
          return block as ToolUseBlock;
        }
      }
    }
    return null;
  }
}
```

### 4.5 Stage: TruncateBashOutput

**Implementation**: `src/pruning/stages/truncate-bash.ts`

**Strategy**: Bash output is often verbose (build logs, test output, npm install). Keep exit code, last N lines, and any ERROR/WARN lines.

**Algorithm**:

```typescript
class TruncateBashOutputStage implements PruningStage {
  name = 'TruncateBashOutput';

  async run(messages: Message[], context: PruningContext): Promise<Message[]> {
    const keepLastLines = this.getKeepLastLines(context.aggressiveness);

    return messages.map(message => ({
      ...message,
      content: message.content.map(block => {
        if (block.type !== 'tool_result') return block;

        const toolUse = this.findToolUse(messages, block.tool_use_id);
        if (!toolUse || toolUse.name !== 'Bash') return block;

        const content = block.content as string;
        return this.truncateBashOutput(block, content, keepLastLines);
      })
    }));
  }

  private truncateBashOutput(
    block: ToolResultBlock,
    content: string,
    keepLastLines: number
  ): ToolResultBlock {
    const lines = content.split('\n');

    if (lines.length <= keepLastLines) {
      return block; // No truncation needed
    }

    // Extract exit code if present
    const exitCodeMatch = content.match(/exit code[:\s]+(\d+)/i);
    const exitCode = exitCodeMatch ? `Exit code: ${exitCodeMatch[1]}\n` : '';

    // Keep lines with ERROR, WARN, or similar keywords
    const importantLines = lines.filter(line =>
      /error|warn|fail|exception|fatal/i.test(line)
    );

    // Keep last N lines
    const lastLines = lines.slice(-keepLastLines);

    // Combine
    const truncatedCount = lines.length - keepLastLines - importantLines.length;

    let compressed = '[Bash output compressed]\n';
    if (exitCode) compressed += exitCode;
    if (importantLines.length > 0) {
      compressed += `\n[Important lines]\n${importantLines.join('\n')}\n`;
    }
    compressed += `\n[Last ${keepLastLines} lines]\n${lastLines.join('\n')}`;
    if (truncatedCount > 0) {
      compressed += `\n... [${truncatedCount} lines truncated]`;
    }

    return {
      ...block,
      content: compressed
    };
  }

  private getKeepLastLines(aggressiveness: string): number {
    switch (aggressiveness) {
      case 'conservative': return 30;
      case 'moderate': return 10;
      case 'aggressive': return 5;
      case 'extreme': return 3;
      default: return 10;
    }
  }

  private findToolUse(messages: Message[], toolUseId: string): ToolUseBlock | null {
    for (const message of messages) {
      for (const block of message.content) {
        if (block.type === 'tool_use' && block.id === toolUseId) {
          return block as ToolUseBlock;
        }
      }
    }
    return null;
  }
}
```

### 4.6 Stage: SummarizeFileContents

**Implementation**: `src/pruning/stages/summarize-files.ts`

**Strategy**: For large file reads (>100 lines), summarize using heuristics or LLM. Heuristic mode keeps imports, exports, function signatures, and class definitions. LLM mode sends to Ollama for intelligent summary.

**Heuristic Algorithm**:

```typescript
class SummarizeFileContentsStage implements PruningStage {
  name = 'SummarizeFileContents';

  async run(messages: Message[], context: PruningContext): Promise<Message[]> {
    const threshold = this.getSummarizationThreshold(context.aggressiveness);

    for (let i = 0; i < messages.length; i++) {
      for (let j = 0; j < messages[i].content.length; j++) {
        const block = messages[i].content[j];
        if (block.type !== 'tool_result') continue;

        const toolUse = this.findToolUse(messages, block.tool_use_id);
        if (!toolUse || toolUse.name !== 'Read') continue;

        const content = block.content as string;
        const lines = content.split('\n');

        if (lines.length > threshold) {
          if (context.config.ollama.enabled && context.config.pruning.strategy === 'ollama') {
            messages[i].content[j] = await this.summarizeWithLLM(block, content, context);
          } else {
            messages[i].content[j] = this.summarizeWithHeuristics(block, content, context);
          }
        }
      }
    }

    return messages;
  }

  private summarizeWithHeuristics(
    block: ToolResultBlock,
    content: string,
    context: PruningContext
  ): ToolResultBlock {
    const lines = content.split('\n');
    const importantLines: string[] = [];

    // Patterns to preserve
    const patterns = [
      /^\s*import /,           // ES6 imports
      /^\s*export /,           // ES6 exports
      /^\s*function /,         // Function declarations
      /^\s*class /,            // Class declarations
      /^\s*interface /,        // TypeScript interfaces
      /^\s*type /,             // TypeScript type aliases
      /^\s*const \w+\s*=/,     // Top-level constants
      /^\s*@\w+/,              // Decorators
      /^\s*\/\*\*/,            // JSDoc comments
      /^\s*#\s*@\w+/,          // Python decorators
      /^\s*def /,              // Python function definitions
      /^\s*class /,            // Python class definitions
    ];

    for (const line of lines) {
      if (patterns.some(pattern => pattern.test(line))) {
        importantLines.push(line);
      }
    }

    // Keep first 10 and last 5 lines as well
    const firstLines = lines.slice(0, 10);
    const lastLines = lines.slice(-5);

    const summary = [
      '[File content summarized]',
      ...firstLines,
      '',
      '[Important declarations]',
      ...importantLines,
      '',
      '[Last lines]',
      ...lastLines,
      '',
      `[${lines.length - firstLines.length - importantLines.length - lastLines.length} lines omitted]`
    ].join('\n');

    return {
      ...block,
      content: summary
    };
  }

  private async summarizeWithLLM(
    block: ToolResultBlock,
    content: string,
    context: PruningContext
  ): Promise<ToolResultBlock> {
    try {
      const summary = await this.callOllama(content, context.config.ollama);
      return {
        ...block,
        content: `[File content summarized by LLM]\n${summary}`
      };
    } catch (err) {
      logger.warn('Ollama summarization failed, falling back to heuristics', err);
      return this.summarizeWithHeuristics(block, content, context);
    }
  }

  private async callOllama(content: string, config: OllamaConfig): Promise<string> {
    const prompt = `Summarize the following code file. Focus on:
1. Main purpose of the file
2. Key functions/classes/exports
3. Important dependencies
4. Notable patterns or architectural decisions

File content:
${content}

Summary:`;

    const response = await fetch(`${config.endpoint}/api/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: config.model,
        prompt,
        stream: false,
        options: {
          temperature: 0.3, // Low temperature for factual summarization
          num_predict: 500  // Max 500 tokens for summary
        }
      })
    });

    if (!response.ok) {
      throw new Error(`Ollama API error: ${response.statusText}`);
    }

    const data = await response.json();
    return data.response;
  }

  private getSummarizationThreshold(aggressiveness: string): number {
    switch (aggressiveness) {
      case 'conservative': return 200;
      case 'moderate': return 100;
      case 'aggressive': return 50;
      case 'extreme': return 30;
      default: return 100;
    }
  }

  private findToolUse(messages: Message[], toolUseId: string): ToolUseBlock | null {
    for (const message of messages) {
      for (const block of message.content) {
        if (block.type === 'tool_use' && block.id === toolUseId) {
          return block as ToolUseBlock;
        }
      }
    }
    return null;
  }
}
```

### 4.7 Stage: CollapseSubAgentOutputs

**Implementation**: `src/pruning/stages/collapse-subagents.ts`

**Strategy**: Sub-agent (Task tool) results can be enormous. Extract key findings, file paths, decisions. Remove verbose exploration steps.

**Algorithm**:

```typescript
class CollapseSubAgentOutputsStage implements PruningStage {
  name = 'CollapseSubAgentOutputs';

  async run(messages: Message[], context: PruningContext): Promise<Message[]> {
    return messages.map(message => ({
      ...message,
      content: message.content.map(block => {
        if (block.type !== 'tool_result') return block;

        const toolUse = this.findToolUse(messages, block.tool_use_id);
        if (!toolUse || toolUse.name !== 'Task') return block;

        const content = block.content as string;
        return this.collapseSubAgentOutput(block, content, context);
      })
    }));
  }

  private collapseSubAgentOutput(
    block: ToolResultBlock,
    content: string,
    context: PruningContext
  ): ToolResultBlock {
    const lines = content.split('\n');

    // Extract file paths mentioned
    const filePaths = lines
      .filter(line => line.includes('/'))
      .map(line => {
        const match = line.match(/([\/\w\-\.]+\.\w+)/);
        return match ? match[1] : null;
      })
      .filter(path => path !== null);

    // Extract decision keywords
    const decisions = lines
      .filter(line => /decided|chosen|selected|implemented|created|modified/i.test(line));

    // Extract errors
    const errors = lines
      .filter(line => /error|fail|exception|warning/i.test(line));

    // Extract final outcome
    const outcome = lines.slice(-10).join('\n');

    const collapsed = [
      '[Sub-agent task output collapsed]',
      '',
      '[Files referenced]',
      ...filePaths.slice(0, 20), // Limit to 20 files
      '',
      '[Key decisions]',
      ...decisions.slice(0, 10), // Limit to 10 decisions
      '',
      ...(errors.length > 0 ? ['[Errors]', ...errors, ''] : []),
      '[Final outcome]',
      outcome,
      '',
      `[${lines.length - 30} lines collapsed]`
    ].join('\n');

    return {
      ...block,
      content: collapsed
    };
  }

  private findToolUse(messages: Message[], toolUseId: string): ToolUseBlock | null {
    for (const message of messages) {
      for (const block of message.content) {
        if (block.type === 'tool_use' && block.id === toolUseId) {
          return block as ToolUseBlock;
        }
      }
    }
    return null;
  }
}
```

### 4.8 Stage: ProtectRecentTurns

**Implementation**: `src/pruning/stages/protect-recent.ts`

**Strategy**: NEVER prune the last N conversation turns (default: 5). Recent context is most valuable for coherent continuation. This is a hard constraint.

**Algorithm**:

```typescript
class ProtectRecentTurnsStage implements PruningStage {
  name = 'ProtectRecentTurns';

  async run(messages: Message[], context: PruningContext): Promise<Message[]> {
    const protectCount = context.preserveLastNTurns;

    // Count conversation turns (pairs of user-assistant messages)
    let turnCount = 0;
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i].role === 'user') {
        turnCount++;
      }
      if (turnCount >= protectCount) {
        // Mark this index as the protection boundary
        const protectionBoundary = i;

        // Tag protected messages (used by TokenBudgetEnforcer)
        for (let j = protectionBoundary; j < messages.length; j++) {
          (messages[j] as any)._protected = true;
        }
        break;
      }
    }

    return messages;
  }
}
```

### 4.9 Stage: TokenBudgetEnforcer

**Implementation**: `src/pruning/stages/budget-enforcer.ts`

**Strategy**: After all other stages, check if we're still over budget. If so, increase aggressiveness and re-run the pipeline. Respect protected messages.

**Algorithm**:

```typescript
class TokenBudgetEnforcerStage implements PruningStage {
  name = 'TokenBudgetEnforcer';

  async run(messages: Message[], context: PruningContext): Promise<Message[]> {
    const currentTokens = estimateTokenCount(messages);

    if (currentTokens <= context.tokenBudget) {
      logger.debug('Token budget satisfied', { currentTokens, budget: context.tokenBudget });
      return messages;
    }

    logger.warn('Token budget exceeded after all stages', {
      currentTokens,
      budget: context.tokenBudget,
      overage: currentTokens - context.tokenBudget
    });

    // Increase aggressiveness
    const nextAggressiveness = this.getNextAggressiveness(context.aggressiveness);

    if (nextAggressiveness === context.aggressiveness) {
      // Already at maximum aggressiveness, cannot compress further
      logger.error('Maximum aggressiveness reached, budget still exceeded', {
        currentTokens,
        budget: context.tokenBudget
      });
      return messages;
    }

    logger.info('Re-running pipeline with increased aggressiveness', {
      from: context.aggressiveness,
      to: nextAggressiveness
    });

    // Re-run pipeline with increased aggressiveness
    const pipeline = new PruningPipeline();
    return pipeline.run(messages, {
      ...context,
      aggressiveness: nextAggressiveness
    });
  }

  private getNextAggressiveness(current: string): string {
    const levels = ['conservative', 'moderate', 'aggressive', 'extreme'];
    const currentIndex = levels.indexOf(current);
    if (currentIndex < levels.length - 1) {
      return levels[currentIndex + 1];
    }
    return current; // Already at maximum
  }
}
```

---

## 5. Phase 2: Session Janitor Architecture

The Session Janitor operates independently of the API proxy. It runs as a PostToolUse hook and modifies session JSONL files on disk. This benefits resumed sessions.

### 5.1 Hook Installation

**Installation Script**: `scripts/install-hook.sh`

```bash
#!/bin/bash

SETTINGS_FILE="$HOME/.claude/settings.json"
HOOK_SCRIPT="$HOME/.claude/hooks/snipsnip-janitor.sh"

# Ensure hooks directory exists
mkdir -p "$HOME/.claude/hooks"

# Copy hook script
cp "$(dirname "$0")/../hooks/snipsnip-janitor.sh" "$HOOK_SCRIPT"
chmod +x "$HOOK_SCRIPT"

# Read current settings
if [ ! -f "$SETTINGS_FILE" ]; then
  echo '{}' > "$SETTINGS_FILE"
fi

# Add PostToolUse hooks using jq
jq --arg hook "$HOOK_SCRIPT" '
  .hooks.PostToolUse.Read = $hook |
  .hooks.PostToolUse.Write = $hook |
  .hooks.PostToolUse.Bash = $hook |
  .hooks.PostToolUse.Grep = $hook |
  .hooks.PostToolUse.Glob = $hook |
  .hooks.PostToolUse.Task = $hook
' "$SETTINGS_FILE" > "$SETTINGS_FILE.tmp"

mv "$SETTINGS_FILE.tmp" "$SETTINGS_FILE"

echo "snipsnip hooks installed successfully"
echo "Hook script: $HOOK_SCRIPT"
```

**Hook Script**: `hooks/snipsnip-janitor.sh`

```bash
#!/bin/bash

# snipsnip Session Janitor Hook
# Receives JSON via stdin, prunes session JSONL file

# Read hook input
INPUT=$(cat)

# Extract fields
SESSION_ID=$(echo "$INPUT" | jq -r '.session_id')
TRANSCRIPT_PATH=$(echo "$INPUT" | jq -r '.transcript_path')
TOOL_NAME=$(echo "$INPUT" | jq -r '.tool_name')

# Check if SnipSnip is enabled
CONFIG_FILE="$HOME/.config/snipsnip/config.json"
if [ ! -f "$CONFIG_FILE" ]; then
  exit 0 # No config, skip pruning
fi

JANITOR_ENABLED=$(jq -r '.sessionJanitor.enabled' "$CONFIG_FILE")
if [ "$JANITOR_ENABLED" != "true" ]; then
  exit 0 # Janitor disabled
fi

# Check for file locks
LOCK_DIR="$HOME/.claude/tasks"
if find "$LOCK_DIR" -name ".lock" -type f 2>/dev/null | grep -q .; then
  # Locks exist, skip this cycle
  exit 0
fi

# Invoke snipsnip janitor (Node.js script)
exec node "$HOME/.config/snipsnip/janitor.js" <<< "$INPUT"
```

### 5.2 Janitor Handler

**Implementation**: `src/janitor/hook-handler.ts`

```typescript
interface HookInput {
  session_id: string;
  trigger: string;
  cwd: string;
  transcript_path: string;
  tool_name: string;
  tool_input: Record<string, unknown>;
}

async function handleHook(input: HookInput): Promise<void> {
  const config = loadConfig();

  // Check if janitor is enabled
  if (!config.sessionJanitor.enabled) {
    return;
  }

  // Check if we should run on this tool
  if (!config.sessionJanitor.runOnToolUse) {
    return;
  }

  // Read session JSONL file
  const sessionLines = await readSessionFile(input.transcript_path);

  // Parse JSONL entries into messages
  const messages = parseSessionEntries(sessionLines);

  // Estimate token count
  const tokensBefore = estimateTokenCount(messages);

  // Determine aggressiveness based on token count
  let aggressiveness = config.pruning.aggressiveness;
  if (tokensBefore > config.sessionJanitor.aggressivenessIncreaseThreshold) {
    aggressiveness = 'aggressive';
  }

  // Run pruning pipeline
  const prunedMessages = await pruningPipeline.run(messages, {
    aggressiveness,
    tokenBudget: config.pruning.tokenBudget,
    preserveLastNTurns: config.pruning.preserveLastNTurns,
    config
  });

  // Estimate token count after pruning
  const tokensAfter = estimateTokenCount(prunedMessages);

  // Convert messages back to JSONL entries
  const prunedEntries = reconstructSessionEntries(prunedMessages, sessionLines);

  // Write back to session file atomically
  await writeSessionFileAtomic(input.transcript_path, prunedEntries);

  // Log pruning action
  await logPruningAction(input.session_id, {
    toolName: input.tool_name,
    tokensBefore,
    tokensAfter,
    reduction: tokensBefore - tokensAfter,
    timestamp: new Date().toISOString()
  });
}

// Entry point (called by hook script)
async function main(): Promise<void> {
  const stdinData = await readStdin();
  const input: HookInput = JSON.parse(stdinData);

  try {
    await handleHook(input);
  } catch (err) {
    // Log error but don't fail (hooks should not block Claude Code)
    console.error('snipsnip janitor error:', err);
    process.exit(0); // Exit successfully even on error
  }
}

main();
```

### 5.3 Session File Parsing

**Implementation**: `src/claude/session-parser.ts`

```typescript
interface SessionEntry {
  type: 'user' | 'assistant' | 'file-history-snapshot';
  message?: Message;
  files?: Array<{ path: string; lastModified: string; hash: string }>;
  sessionId: string;
  timestamp: string;
  uuid: string;
  parentUuid: string | null;
  cwd: string;
  version: string;
}

function parseSessionEntries(lines: string[]): Message[] {
  const messages: Message[] = [];

  for (const line of lines) {
    if (!line.trim()) continue;

    const entry: SessionEntry = JSON.parse(line);

    // Only process user and assistant entries
    if (entry.type === 'user' || entry.type === 'assistant') {
      if (entry.message) {
        messages.push(entry.message);
      }
    }
    // file-history-snapshot entries are ignored for pruning
  }

  return messages;
}

function reconstructSessionEntries(
  messages: Message[],
  originalLines: string[]
): string[] {
  // Parse original entries to preserve metadata
  const originalEntries: SessionEntry[] = originalLines
    .filter(line => line.trim())
    .map(line => JSON.parse(line));

  // Build map of original entries by message content hash
  const entryMap = new Map<string, SessionEntry>();
  for (const entry of originalEntries) {
    if (entry.message) {
      const hash = hashMessage(entry.message);
      entryMap.set(hash, entry);
    }
  }

  // Reconstruct entries with pruned messages
  const reconstructed: string[] = [];

  for (const message of messages) {
    const hash = hashMessage(message);
    const originalEntry = entryMap.get(hash);

    if (originalEntry) {
      // Preserve original entry metadata, update message
      const newEntry: SessionEntry = {
        ...originalEntry,
        message
      };
      reconstructed.push(JSON.stringify(newEntry));
    } else {
      // Message was not in original entries (should not happen)
      console.warn('Message not found in original entries', { hash });
    }
  }

  // Preserve file-history-snapshot entries
  for (const entry of originalEntries) {
    if (entry.type === 'file-history-snapshot') {
      reconstructed.push(JSON.stringify(entry));
    }
  }

  return reconstructed;
}

function hashMessage(message: Message): string {
  // Simple hash for matching messages
  return JSON.stringify({
    role: message.role,
    contentLength: message.content.length,
    firstBlockType: message.content[0]?.type
  });
}
```

### 5.4 Atomic File Writing

**Implementation**: `src/janitor/file-writer.ts`

```typescript
import fs from 'node:fs/promises';
import path from 'node:path';

async function writeSessionFileAtomic(
  sessionPath: string,
  entries: string[]
): Promise<void> {
  const tmpPath = `${sessionPath}.tmp`;

  try {
    // Write to temporary file
    const content = entries.join('\n') + '\n';
    await fs.writeFile(tmpPath, content, 'utf8');

    // Atomic rename (same filesystem)
    await fs.rename(tmpPath, sessionPath);

  } catch (err) {
    // Clean up temp file on error
    try {
      await fs.unlink(tmpPath);
    } catch {}
    throw err;
  }
}

async function readSessionFile(sessionPath: string): Promise<string[]> {
  const content = await fs.readFile(sessionPath, 'utf8');
  return content.split('\n').filter(line => line.trim());
}
```

### 5.5 Pruning Log

**Implementation**: `src/janitor/pruning-log.ts`

```typescript
interface PruningLogEntry {
  sessionId: string;
  timestamp: string;
  toolName: string;
  tokensBefore: number;
  tokensAfter: number;
  reduction: number;
  aggressiveness: string;
}

async function logPruningAction(
  sessionId: string,
  data: Omit<PruningLogEntry, 'sessionId'>
): Promise<void> {
  const logDir = path.join(os.homedir(), '.config', 'snipsnip', 'logs');
  await fs.mkdir(logDir, { recursive: true });

  const logPath = path.join(logDir, `${sessionId}.pruning-log.jsonl`);

  const entry: PruningLogEntry = {
    sessionId,
    ...data
  };

  // Append to log file
  await fs.appendFile(logPath, JSON.stringify(entry) + '\n', 'utf8');
}

async function readPruningLog(sessionId: string): Promise<PruningLogEntry[]> {
  const logPath = path.join(
    os.homedir(),
    '.config',
    'snipsnip',
    'logs',
    `${sessionId}.pruning-log.jsonl`
  );

  try {
    const content = await fs.readFile(logPath, 'utf8');
    return content
      .split('\n')
      .filter(line => line.trim())
      .map(line => JSON.parse(line));
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
      return []; // Log file doesn't exist yet
    }
    throw err;
  }
}
```

---

## 6. Configuration System

Configuration is stored in `~/.config/snipsnip/config.json` (XDG-compliant).

### 6.1 Configuration Schema

**Implementation**: `src/config/schema.ts`

```typescript
import { z } from 'zod';

const ProxyConfigSchema = z.object({
  port: z.number().int().min(1024).max(65535).default(7847),
  upstream: z.string().url().default('https://api.anthropic.com'),
  enabled: z.boolean().default(true),
  logLevel: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
  enableHttps: z.boolean().default(false),
  sslCert: z.string().optional(),
  sslKey: z.string().optional()
});

const PruningConfigSchema = z.object({
  strategy: z.enum(['heuristic', 'ollama']).default('heuristic'),
  aggressiveness: z.enum(['conservative', 'moderate', 'aggressive', 'extreme']).default('moderate'),
  tokenBudget: z.number().int().min(10000).max(200000).default(180000),
  preserveLastNTurns: z.number().int().min(1).max(20).default(5),
  preserveSystemMessages: z.boolean().default(true)
});

const FileReadStrategySchema = z.object({
  action: z.enum(['summarize', 'truncate']).default('summarize'),
  keepLines: z.number().int().min(5).max(200).default(20),
  prioritizePatterns: z.array(z.string()).default([
    'import', 'export', 'function', 'class', 'interface', 'type'
  ])
});

const BashOutputStrategySchema = z.object({
  action: z.enum(['truncate']).default('truncate'),
  keepLastLines: z.number().int().min(3).max(50).default(10),
  preserveErrors: z.boolean().default(true),
  preserveExitCode: z.boolean().default(true)
});

const SearchResultStrategySchema = z.object({
  action: z.enum(['compress']).default('compress'),
  keepFilenames: z.boolean().default(true),
  keepSnippets: z.boolean().default(true),
  maxSnippetLength: z.number().int().min(50).max(500).default(200)
});

const FailedToolStrategySchema = z.object({
  action: z.enum(['remove']).default('remove'),
  keepLastFailurePerTool: z.boolean().default(false)
});

const DuplicateReadStrategySchema = z.object({
  action: z.enum(['dedup']).default('dedup'),
  keepLatest: z.boolean().default(true)
});

const SubAgentOutputStrategySchema = z.object({
  action: z.enum(['summarize']).default('summarize'),
  preserveDecisions: z.boolean().default(true),
  preserveErrors: z.boolean().default(true)
});

const StrategiesConfigSchema = z.object({
  fileReads: FileReadStrategySchema.default({}),
  bashOutput: BashOutputStrategySchema.default({}),
  searchResults: SearchResultStrategySchema.default({}),
  failedTools: FailedToolStrategySchema.default({}),
  duplicateReads: DuplicateReadStrategySchema.default({}),
  subAgentOutputs: SubAgentOutputStrategySchema.default({})
});

const OllamaConfigSchema = z.object({
  enabled: z.boolean().default(false),
  model: z.string().default('llama3.2:3b'),
  endpoint: z.string().url().default('http://localhost:11434'),
  timeout: z.number().int().min(5000).max(120000).default(30000),
  fallbackToHeuristic: z.boolean().default(true)
});

const SessionJanitorConfigSchema = z.object({
  enabled: z.boolean().default(false),
  runOnToolUse: z.boolean().default(true),
  aggressivenessIncreaseThreshold: z.number().int().min(50000).max(200000).default(150000)
});

export const ConfigSchema = z.object({
  proxy: ProxyConfigSchema.default({}),
  pruning: PruningConfigSchema.default({}),
  strategies: StrategiesConfigSchema.default({}),
  ollama: OllamaConfigSchema.default({}),
  sessionJanitor: SessionJanitorConfigSchema.default({})
});

export type Config = z.infer<typeof ConfigSchema>;
```

### 6.2 Configuration Loading

**Implementation**: `src/config/loader.ts`

```typescript
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { ConfigSchema, Config } from './schema';

const DEFAULT_CONFIG_PATH = path.join(
  os.homedir(),
  '.config',
  'snipsnip',
  'config.json'
);

export async function loadConfig(configPath?: string): Promise<Config> {
  const actualPath = configPath || DEFAULT_CONFIG_PATH;

  try {
    const content = await fs.readFile(actualPath, 'utf8');
    const parsed = JSON.parse(content);

    // Validate and apply defaults
    const config = ConfigSchema.parse(parsed);

    return config;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
      // Config file doesn't exist, use defaults
      console.warn('Config file not found, using defaults');
      return ConfigSchema.parse({});
    }
    throw err;
  }
}

export async function saveConfig(config: Config, configPath?: string): Promise<void> {
  const actualPath = configPath || DEFAULT_CONFIG_PATH;

  // Ensure directory exists
  await fs.mkdir(path.dirname(actualPath), { recursive: true });

  // Write config file
  await fs.writeFile(
    actualPath,
    JSON.stringify(config, null, 2),
    'utf8'
  );
}
```

### 6.3 Default Configuration

**Implementation**: `src/config/defaults.ts`

```typescript
export const DEFAULT_CONFIG: Config = {
  proxy: {
    port: 7847,
    upstream: 'https://api.anthropic.com',
    enabled: true,
    logLevel: 'info',
    enableHttps: false
  },
  pruning: {
    strategy: 'heuristic',
    aggressiveness: 'moderate',
    tokenBudget: 180000,
    preserveLastNTurns: 5,
    preserveSystemMessages: true
  },
  strategies: {
    fileReads: {
      action: 'summarize',
      keepLines: 20,
      prioritizePatterns: ['import', 'export', 'function', 'class', 'interface', 'type']
    },
    bashOutput: {
      action: 'truncate',
      keepLastLines: 10,
      preserveErrors: true,
      preserveExitCode: true
    },
    searchResults: {
      action: 'compress',
      keepFilenames: true,
      keepSnippets: true,
      maxSnippetLength: 200
    },
    failedTools: {
      action: 'remove',
      keepLastFailurePerTool: false
    },
    duplicateReads: {
      action: 'dedup',
      keepLatest: true
    },
    subAgentOutputs: {
      action: 'summarize',
      preserveDecisions: true,
      preserveErrors: true
    }
  },
  ollama: {
    enabled: false,
    model: 'llama3.2:3b',
    endpoint: 'http://localhost:11434',
    timeout: 30000,
    fallbackToHeuristic: true
  },
  sessionJanitor: {
    enabled: false,
    runOnToolUse: true,
    aggressivenessIncreaseThreshold: 150000
  }
};
```

---

## 7. Module Structure

```
snipsnip/
├── src/
│   ├── index.ts                          # CLI entry point
│   │
│   ├── config/
│   │   ├── schema.ts                     # Zod configuration schema
│   │   ├── loader.ts                     # Load/save config from disk
│   │   └── defaults.ts                   # Default configuration values
│   │
│   ├── proxy/
│   │   ├── server.ts                     # HTTP/HTTPS proxy server
│   │   ├── interceptor.ts                # Request interception and message extraction
│   │   └── stream-passthrough.ts         # SSE streaming response handling
│   │
│   ├── pruning/
│   │   ├── pipeline.ts                   # Orchestrates pruning stages
│   │   ├── token-estimator.ts            # Token count estimation (heuristic)
│   │   │
│   │   ├── stages/
│   │   │   ├── deduplicate-reads.ts      # Remove duplicate file reads
│   │   │   ├── remove-failed.ts          # Remove failed tool attempts
│   │   │   ├── compress-results.ts       # Compress tool results (Grep/Glob/Read)
│   │   │   ├── truncate-bash.ts          # Truncate bash output
│   │   │   ├── summarize-files.ts        # Summarize file contents (heuristic or LLM)
│   │   │   ├── collapse-subagents.ts     # Collapse sub-agent outputs
│   │   │   ├── protect-recent.ts         # Protect last N turns
│   │   │   └── budget-enforcer.ts        # Enforce token budget, increase aggressiveness
│   │   │
│   │   └── types.ts                      # Shared pruning types and interfaces
│   │
│   ├── janitor/
│   │   ├── hook-handler.ts               # PostToolUse hook entry point
│   │   ├── file-writer.ts                # Atomic JSONL file writing
│   │   └── pruning-log.ts                # Pruning action logging
│   │
│   ├── claude/
│   │   ├── message-types.ts              # Claude API message type definitions
│   │   ├── session-parser.ts             # Parse JSONL session files
│   │   └── tool-types.ts                 # Tool use/result type definitions
│   │
│   ├── ollama/
│   │   ├── client.ts                     # Ollama API client
│   │   └── summarizer.ts                 # LLM-based summarization
│   │
│   └── utils/
│       ├── logger.ts                     # Structured logging
│       └── file-lock.ts                  # flock-compatible file locking
│
├── hooks/
│   └── snipsnip-janitor.sh              # Bash hook script (installed to ~/.claude/hooks/)
│
├── scripts/
│   ├── install-hook.sh                   # Install PostToolUse hooks
│   ├── uninstall-hook.sh                 # Remove hooks from settings.json
│   └── init-config.sh                    # Create default config file
│
├── tests/
│   ├── fixtures/
│   │   ├── sample-session.jsonl          # Sample session file for testing
│   │   └── sample-messages.json          # Sample messages array
│   │
│   ├── proxy/
│   │   ├── server.test.ts
│   │   ├── interceptor.test.ts
│   │   └── stream.test.ts
│   │
│   ├── pruning/
│   │   ├── pipeline.test.ts
│   │   ├── token-estimator.test.ts
│   │   └── stages/
│   │       ├── deduplicate-reads.test.ts
│   │       ├── remove-failed.test.ts
│   │       └── ...
│   │
│   └── janitor/
│       ├── hook-handler.test.ts
│       └── file-writer.test.ts
│
├── package.json
├── tsconfig.json
├── README.md
├── ARCHITECTURE.md                       # This document
└── LICENSE
```

---

## 8. Security Considerations

### 8.1 API Key Handling

- Proxy MUST forward `Authorization` header without logging or storing
- Proxy runs on localhost only (no external network exposure)
- No API keys are written to disk (config file does not contain keys)

### 8.2 Network Security

- Proxy binds to `localhost` (127.0.0.1) only, not `0.0.0.0`
- HTTPS support is optional and only for testing (production uses HTTP to localhost)
- Upstream connection to Anthropic API uses HTTPS (TLS 1.2+)

### 8.3 File System Security

- Session janitor respects Claude Code's file locks (flock-based)
- Atomic writes prevent partial/corrupted session files
- Pruning logs contain metadata only, no message content

### 8.4 Hook Security

- Hooks run with user's privileges (no privilege escalation)
- Hooks exit gracefully on error (cannot block Claude Code)
- Hook scripts are installed to user's home directory only

### 8.5 Code Injection Prevention

- All JSON parsing uses strict validation (Zod schemas)
- No `eval()` or dynamic code execution
- Tool results are treated as plain text, not executed

---

## 9. Failure Modes and Recovery

### 9.1 Proxy Crash

**Symptom**: Claude Code cannot connect to localhost:7847

**Recovery**:
1. Claude Code displays connection error
2. User can set `ANTHROPIC_BASE_URL` back to default (unset the env var)
3. Claude Code works normally without pruning

**Prevention**: Proxy should catch all exceptions and log them, never crash

### 9.2 Janitor Crash

**Symptom**: PostToolUse hook exits with error code

**Recovery**:
1. Claude Code ignores hook exit code (hooks are backgrounded)
2. Session file remains unchanged
3. Next hook invocation will try again

**Prevention**: Hook handler should catch all exceptions, log, and exit 0

### 9.3 Corrupt JSONL File

**Symptom**: Session file contains invalid JSON on a line

**Recovery**:
1. Janitor catches parse error, logs warning, skips pruning
2. Original session file is preserved
3. User can manually fix or delete corrupt line

**Prevention**: Atomic writes ensure partial writes never occur

### 9.4 Token Overestimation

**Symptom**: Pruned messages are still too aggressive, context is over-compressed

**Recovery**:
1. User decreases aggressiveness in config
2. Proxy uses new setting on next request
3. Session janitor can be disabled temporarily

**Prevention**: Conservative defaults, user-configurable thresholds

### 9.5 Token Underestimation

**Symptom**: Anthropic API returns `400 Bad Request` with `context_length_exceeded` error

**Recovery**:
1. Proxy logs the error
2. TokenBudgetEnforcer increases aggressiveness on next request
3. User can manually decrease `tokenBudget` in config

**Prevention**: Use conservative character-to-token ratio (overestimate tokens)

### 9.6 Ollama Timeout

**Symptom**: LLM summarization takes too long or Ollama is unreachable

**Recovery**:
1. Timeout fires after 30 seconds (configurable)
2. Stage falls back to heuristic summarization
3. Pruning continues normally

**Prevention**: Default to heuristic mode, LLM mode is opt-in

### 9.7 File Lock Contention

**Symptom**: Session janitor sees a lock file and skips pruning

**Recovery**:
1. Janitor exits immediately (no modification)
2. Next hook invocation checks again
3. Lock will be released when tool execution completes

**Prevention**: Check for locks before every write operation

---

## 10. Future Enhancements

### 10.1 Web Dashboard

**Description**: Web UI for configuration, monitoring, and analytics

**Features**:
- Real-time token reduction metrics
- Session-by-session pruning stats
- Configuration editor with validation
- Pruning log viewer with filtering
- Historical token usage graphs

**Implementation**:
- Express server on localhost:7848
- React frontend (single-page app)
- WebSocket for real-time updates
- Access to config and log files

### 10.2 Machine Learning-Based Pruning

**Description**: Train a model to predict which content is least valuable

**Features**:
- Learn from user's manual compaction decisions
- Predict importance scores for each message block
- Adaptive pruning based on conversation context
- Fine-tune on user's coding patterns

**Implementation**:
- Collect training data from compaction logs
- Train a small transformer model (distilBERT-based)
- Inference runs locally (no cloud API calls)
- Integrate as a new pruning stage

### 10.3 Multi-Session Context Sharing

**Description**: Share summaries across related sessions

**Features**:
- Detect related sessions (same project, similar files)
- Generate cross-session context summaries
- Inject relevant context from previous sessions
- Deduplicate knowledge across sessions

**Implementation**:
- Session similarity detection (embedding-based)
- Summary cache with TTL
- Optional injection into system messages

### 10.4 Integration with Other LLM CLIs

**Description**: Support other tools beyond Claude Code

**Features**:
- OpenAI API compatibility (for ChatGPT CLI tools)
- Anthropic Messages API compatibility (generic)
- Configurable message format parsers
- Tool result detection heuristics

**Implementation**:
- Pluggable message format adapters
- Tool name mapping configurations
- Generic pruning strategies

### 10.5 Cloud-Based Pruning Service

**Description**: Centralized pruning for team deployments

**Features**:
- Shared pruning configurations for teams
- Centralized token usage analytics
- Role-based access control
- API endpoint for proxying requests

**Implementation**:
- Cloud-hosted proxy (AWS Lambda or similar)
- Team configuration management
- Usage billing and rate limiting
- End-to-end encryption for API keys

### 10.6 Conversation Importance Scoring

**Description**: Use LLM to score each message block's importance

**Features**:
- Query local LLM to assess importance (0-10 scale)
- Remove low-scoring blocks first
- Preserve high-importance blocks even under budget pressure
- Learn importance weights from user feedback

**Implementation**:
- New pruning stage: ImportanceScorer
- Ollama API for scoring (batched requests)
- Score caching to avoid re-scoring
- Configurable importance thresholds

### 10.7 Semantic Context Preservation

**Description**: Ensure pruned context maintains semantic coherence

**Features**:
- Detect cross-references between messages
- Preserve referenced content even if old
- Maintain dependency chains (tool use → tool result)
- Detect incomplete conversations and protect them

**Implementation**:
- Dependency graph construction
- Reference detection heuristics
- Graph-based pruning decisions

### 10.8 Prompt Caching Optimization

**Description**: Optimize pruning to maximize Anthropic's prompt caching effectiveness

**Features**:
- Preserve cache breakpoints (system messages, first user message)
- Prune within cache blocks to maintain cache hits
- Estimate cache savings in token reduction reports

**Implementation**:
- Detect prompt caching usage in requests
- Cache-aware pruning strategies
- Cache hit rate tracking

---

## Appendix A: Claude API Message Format

### Message Structure

```typescript
interface Message {
  role: 'user' | 'assistant';
  content: Array<TextBlock | ToolUseBlock | ToolResultBlock>;
}

interface TextBlock {
  type: 'text';
  text: string;
}

interface ToolUseBlock {
  type: 'tool_use';
  id: string; // e.g., "toolu_01A2B3C4D5E6F7G8H9I0J1K2"
  name: string; // e.g., "Read", "Write", "Bash"
  input: Record<string, unknown>; // Tool-specific parameters
}

interface ToolResultBlock {
  type: 'tool_result';
  tool_use_id: string; // References ToolUseBlock.id
  content: string; // Tool output
  is_error?: boolean; // Optional error flag
}
```

### Example Conversation

```json
[
  {
    "role": "user",
    "content": [
      { "type": "text", "text": "Read the authentication file" }
    ]
  },
  {
    "role": "assistant",
    "content": [
      { "type": "text", "text": "I'll read the authentication file for you." },
      {
        "type": "tool_use",
        "id": "toolu_01ABC",
        "name": "Read",
        "input": { "file_path": "/home/user/project/src/auth.ts" }
      }
    ]
  },
  {
    "role": "user",
    "content": [
      {
        "type": "tool_result",
        "tool_use_id": "toolu_01ABC",
        "content": "     1→import { verify } from 'jsonwebtoken';\n     2→\n     3→export function authenticate(token: string) {\n..."
      }
    ]
  },
  {
    "role": "assistant",
    "content": [
      { "type": "text", "text": "I can see the authentication implementation uses JWT..." }
    ]
  }
]
```

---

## Appendix B: Token Estimation Accuracy

Character-based token estimation is reasonably accurate for English text:

| Content Type | Chars/Token | Accuracy | Notes |
|---|---|---|---|
| English prose | 4.5 | ±15% | Varies by writing style |
| Code (JavaScript/TypeScript) | 3.0 | ±20% | More compact than prose |
| JSON | 4.0 | ±10% | Predictable structure |
| Bash output | 4.0 | ±25% | Varies by command type |
| Error messages | 4.5 | ±15% | Similar to prose |

**Recommended heuristic**: 3.5 characters per token (conservative, slightly overestimates)

**Alternative**: Call Anthropic's token counting endpoint (requires API call, adds latency)

---

## Appendix C: File Lock Detection

Claude Code uses flock-based locking. Lock files are at `~/.claude/tasks/<task-id>/.lock`.

**Detection Strategy**:

```bash
# Check if any lock files exist
if find ~/.claude/tasks -name ".lock" -type f 2>/dev/null | grep -q .; then
  echo "Locks detected, skipping pruning"
  exit 0
fi
```

**Alternative** (more robust):

```typescript
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

async function hasActiveLocks(): Promise<boolean> {
  const tasksDir = path.join(os.homedir(), '.claude', 'tasks');

  try {
    const entries = await fs.readdir(tasksDir, { withFileTypes: true });

    for (const entry of entries) {
      if (entry.isDirectory()) {
        const lockPath = path.join(tasksDir, entry.name, '.lock');
        try {
          await fs.access(lockPath);
          return true; // Lock file exists
        } catch {
          // Lock file doesn't exist, continue
        }
      }
    }

    return false; // No locks found
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
      return false; // Tasks directory doesn't exist
    }
    throw err;
  }
}
```

---

END OF LINE.
