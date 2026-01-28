# Product Requirements Document (PRD)

## Project Identity

- **Name**: SnipSnip
- **Type**: CLI tool / local proxy server
- **Version**: 0.1.0
- **License**: MIT
- **Author**: Jason Paul Michaels
- **Repository**: https://github.com/sanchez314c/snipsnip

## Problem Statement

Claude Code conversations accumulate tokens from file reads, bash output, search results, and tool call outputs. As sessions grow, the context window fills up, degrading response quality and forcing manual compaction that destroys historical nuance. There is no proactive mechanism to manage what stays in the context window.

Specific pain points:
- Duplicate file reads (same file read 3+ times) waste tokens on stale content
- Failed tool attempts (error + retry) consume context for zero value
- Verbose bash output (build logs, test output) can be 10-30KB per command
- Sub-agent outputs are often 5-80KB of exploration that could be compressed to key findings
- Search results return full match context when filenames and snippets suffice

## Solution

SnipSnip is a two-phase system that operates at different layers of the Claude Code execution pipeline.

### Phase 1: API Proxy (Real-Time Interception)

A local HTTP proxy that sits between Claude Code and the Anthropic API. It intercepts the messages array in POST /v1/messages requests and runs a configurable, multi-stage pruning pipeline before forwarding to upstream.

Integration is transparent: Claude Code already supports the `ANTHROPIC_BASE_URL` environment variable. Point it to the proxy and pruning happens automatically.

### Phase 2: Session Janitor (Persistent Optimization)

A PostToolUse hook that rewrites the session JSONL file after each tool call. Benefits resumed sessions (`--resume` loads the optimized version). Operates independently of the proxy.

## Core Features

### Pruning Pipeline (9 stages, ordered)

1. **Deduplicate Reads** (order 10) - Remove earlier reads of the same file, keep latest
2. **Remove Failed** (order 20) - Remove failed tool attempts that were successfully retried (fingerprint-matched)
3. **Compress Search Results** (order 30) - Collapse Grep/Glob output to file lists and key snippets
4. **Truncate Bash** (order 40) - Keep exit status + last N lines + error lines
5. **Summarize Files** (order 50) - Truncate large file reads to first/last N lines with forward-reference preservation
6. **Collapse Sub-agents** (order 60) - Truncate Task tool output to configurable max length
7. **Protect Recent** (order 90) - Restore last N turns from original (never prune recent context)
8. **Message Repair** (order 95) - Fix API invariants (alternation, orphaned tool blocks, empty messages)
9. **Budget Enforcer** (order 100) - Emergency oldest-message removal if still over budget

### Budget Escalation

If the first pass doesn't meet the token budget, the pipeline re-runs at higher aggressiveness (gentle -> moderate -> aggressive -> extreme), up to 3 escalation attempts.

### Early Exit Optimization

If estimated tokens are below 50% of budget, the pipeline is skipped entirely to minimize latency.

### Dashboard

Real-time web dashboard at `/dashboard` on the proxy port. Shows tokens saved, cost savings, model breakdown, session history, stage breakdown charts, and a live event feed via SSE.

### Statistics Persistence

Append-only JSONL log with periodic JSON aggregate snapshots. Stats available via `snipsnip stats` CLI command and `/api/stats` HTTP endpoint.

### Configuration System

Zod-validated JSON config at `~/.config/snipsnip/config.json`. Supports environment variable overrides (`SNIPSNIP_PORT`, `SNIPSNIP_UPSTREAM`, `SNIPSNIP_AGGRESSIVENESS`, `SNIPSNIP_TOKEN_BUDGET`, `SNIPSNIP_LOG_LEVEL`). Per-stage enable/disable and fine-tuning.

## Tech Stack

- **Runtime**: Node.js 20+
- **Language**: TypeScript (strict mode, ES2022 target, NodeNext modules)
- **Dependencies**: commander (CLI), chalk (output formatting), pino/pino-pretty (structured logging), zod (config validation)
- **Dev Dependencies**: vitest (testing), eslint + typescript-eslint (linting), tsx (dev runner)
- **Proxy**: Native Node.js http/https modules
- **Dashboard**: Inline HTML/CSS/JS, Chart.js via CDN

## Architecture

```
Claude Code  ---->  snipsnip proxy (localhost:7847)  ---->  Anthropic API
                         |
                    Pruning Pipeline
                    (9 ordered stages)
                         |
                    Dashboard (SSE)
                    Stats Store
```

Key modules:
- `src/index.ts` - CLI entry (commander)
- `src/proxy/server.ts` - HTTP proxy with dashboard routing
- `src/proxy/interceptor.ts` - Request parsing, pipeline invocation, early exit
- `src/pruning/pipeline.ts` - Stage orchestration with budget escalation
- `src/pruning/stages/*.ts` - 9 individual pruning stage implementations
- `src/pruning/token-estimator.ts` - Content-type-aware token count heuristic
- `src/config/schema.ts` - Zod config schema with defaults
- `src/dashboard/*.ts` - Stats store, SSE emitter, API routes, HTML template, pricing
- `src/janitor/*.ts` - Hook handler, atomic file writer, pruning log
- `src/claude/*.ts` - Message types, session parser, tool types

## Target Users

Claude Code power users who:
- Run long sessions (1+ hours)
- Work with large codebases (many file reads)
- Use sub-agents and multi-step tool workflows
- Want to delay or avoid compaction

## Non-Goals

- Not a general-purpose LLM proxy
- Not a conversation history viewer or search tool
- No multi-user or cloud deployment support
- No modification of API responses (output passthrough only)
- No key storage or credential management

## Success Criteria

- 40-60% token reduction (conservative mode) without meaningful context loss
- Sub-100ms latency per request
- Zero impact on streaming SSE responses
- Transparent integration (no Claude Code source changes)
- API key passthrough without logging

## Security Requirements

- Proxy binds to localhost only (127.0.0.1)
- API keys pass through without logging or storage
- CORS restricted to localhost origins
- Atomic file writes with exclusive locks for session data
- No eval, no dynamic code execution, no command injection vectors

## Current Status

v0.1.0 - Core proxy, all 9 pruning stages, dashboard, stats persistence, CLI, hook installer. Session janitor hook forwarding is implemented but direct JSONL pruning is not yet active (proxy mode is the production path).
