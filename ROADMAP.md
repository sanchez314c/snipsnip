# SnipSnip Roadmap

## Phase 0: Foundation (Current)
- [x] Project scaffolding and architecture documentation
- [x] TypeScript type definitions for Claude Code session format
- [x] Pruning pipeline interface design with pluggable stages
- [x] Configuration system with Zod validation
- [x] Token estimation heuristics
- [ ] Unit tests for token estimator
- [ ] Unit tests for each pruning stage with fixture data

## Phase 1: API Proxy — Core
The primary value driver. Real-time context compression during active sessions.

- [ ] HTTP proxy server with request/response passthrough
- [ ] SSE streaming response handling (pipe-through, no modification)
- [ ] Request body interception for `/v1/messages` endpoint
- [ ] Header forwarding (Authorization, anthropic-version, etc.)
- [ ] Pruning pipeline integration into request interceptor
- [ ] Token budget tracking across requests
- [ ] Dry-run mode for testing without modifying requests
- [ ] PID file management for start/stop lifecycle
- [ ] CLI commands: `start`, `stop`, `status`
- [ ] Integration test: proxy with mock upstream
- [ ] Integration test: proxy with real Anthropic API (manual)

### Launch Checklist
- [ ] Launch Claude Code with `ANTHROPIC_BASE_URL=http://localhost:PORT claude`
- [ ] Verify proxy correctly forwards all request types
- [ ] Verify streaming responses work end-to-end
- [ ] Verify pruning reduces token count measurably
- [ ] Verify no data corruption in forwarded requests
- [ ] Benchmark: measure proxy-added latency (<50ms target)

## Phase 2: Pruning Stages — Refinement
Tune each pruning stage for maximum token savings with minimal context loss.

### Stage: Deduplicate File Reads
- [ ] Handle partial reads (offset/limit parameters)
- [ ] Preserve reads that target different line ranges of the same file
- [ ] Test with sessions containing 10+ reads of the same file

### Stage: Remove Failed Attempts
- [ ] Improve error detection patterns (cover more tool types)
- [ ] Handle cascading failures (A fails -> B fails -> C succeeds)
- [ ] Preserve informational errors that guided the solution

### Stage: Compress Search Results
- [ ] Better heuristics for which grep lines are referenced later
- [ ] Preserve file paths that appear in subsequent Edit/Write calls
- [ ] Handle structured output modes (files_with_matches, count, content)

### Stage: Truncate Bash Output
- [ ] Detect build output vs. runtime output vs. test output
- [ ] Preserve test failure details more intelligently
- [ ] Handle ANSI color codes in output

### Stage: Summarize File Contents
- [ ] Preserve lines that are referenced in subsequent Edit operations
- [ ] Detect and preserve import/export declarations
- [ ] Detect and preserve function signatures
- [ ] Optional: LLM-assisted summarization via Ollama

### Stage: Collapse Sub-Agent Outputs
- [ ] Extract "Key Findings" sections if present
- [ ] Preserve file paths and code snippets from agent output
- [ ] Handle nested agent outputs (agents spawning agents)

### Stage: Budget Enforcer
- [ ] Implement escalating aggressiveness (re-run pipeline at higher level)
- [ ] Smarter oldest-message removal (prefer removing tool results over text)
- [ ] Warn when budget requires removing protected turns

## Phase 3: Session Janitor — Hook Integration
Persistent optimization for resumed sessions.

- [ ] PostToolUse hook installation into Claude Code settings.json
- [ ] Hook script receives events and forwards to janitor process
- [ ] Janitor reads session JSONL, applies pruning pipeline
- [ ] Atomic write-back with temp file + rename
- [ ] File locking to prevent corruption during concurrent access
- [ ] Pruning sidecar log for auditing and rollback
- [ ] Unix socket listener for low-latency hook event processing
- [ ] CLI commands: `install-hook`, `uninstall-hook`

## Phase 4: Observability
- [ ] Pruning stats dashboard (terminal-based via blessed/ink)
- [ ] Per-session pruning history viewer
- [ ] Token savings graph over time
- [ ] Most-pruned content type breakdown
- [ ] Alert when pruning is insufficient (budget consistently exceeded)
- [ ] Web-based dashboard (optional, Vite + React)

## Phase 5: Intelligent Pruning
- [ ] Local LLM integration via Ollama for semantic summarization
- [ ] Conversation importance scoring (which turns matter most)
- [ ] Adaptive learning: track which pruned content gets re-requested
- [ ] Cross-reference with later conversation to identify important context
- [ ] Preserve "decision points" — turns where architectural choices were made
- [ ] Custom pruning rules via user-defined patterns

## Phase 6: Advanced Features
- [ ] Multi-session awareness: share summaries across related sessions
- [ ] Pre-emptive pruning: predict context pressure and prune proactively
- [ ] Conversation branching: save pre-prune state for rollback
- [ ] Integration with Claude Code's native compaction system
- [ ] Plugin system for custom pruning stages
- [ ] HTTPS proxy mode (for environments requiring TLS locally)

## Non-Goals (Explicitly Out of Scope)
- Modifying Claude Code's source code or binary
- Intercepting responses from the API (responses pass through unmodified)
- Storing or logging API keys or authentication tokens
- Network-accessible proxy (always localhost-only)
- Real-time context modification during active sessions without proxy
  (Claude Code holds conversation in memory — can't modify live context
  by editing the JSONL file, only by intercepting API calls)
