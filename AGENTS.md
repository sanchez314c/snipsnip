# SnipSnip — Claude Code Context Pruner

## Project Overview
Real-time context window optimizer for Claude Code. Intercepts API calls via local proxy and compresses conversation history to extend effective context length.

## Quick Reference
- **Language**: TypeScript (Node.js 20+, ESM)
- **Build**: `tsc` (strict mode, NodeNext modules)
- **Test**: `vitest`
- **Run**: `tsx src/index.ts start`
- **Config**: `~/.config/snipsnip/config.json`

## Architecture
Two-phase system:
1. **API Proxy** (Phase 1): HTTP proxy on localhost, intercepts `/v1/messages`, runs pruning pipeline, forwards to Anthropic API
2. **Session Janitor** (Phase 2): PostToolUse hook that prunes session JSONL files for `--resume` optimization

## Key Files
- `src/index.ts` — CLI entry point (commander)
- `src/proxy/server.ts` — HTTP proxy server
- `src/proxy/interceptor.ts` — Request parsing + pruning pipeline invocation
- `src/pruning/pipeline.ts` — Orchestrates pruning stages
- `src/pruning/stages/*.ts` — Individual pruning stage implementations
- `src/pruning/token-estimator.ts` — Token count heuristic (~3.75 chars/token)
- `src/config/schema.ts` — Zod config schema
- `src/claude/message-types.ts` — Claude API + session JSONL types
- `ARCHITECTURE.md` — Deep technical design document

## Claude Code Session Format
- Location: `~/.claude/projects/<project>/<session-id>.jsonl`
- Format: JSONL, one entry per line
- Key fields: `type`, `message.role`, `message.content[]` (text, tool_use, tool_result blocks)
- In-memory during active session (JSONL edit won't affect live context)
- Re-read from disk on `--resume`

## Important Constraints
- Proxy MUST bind to localhost only (security)
- API keys pass through without logging
- Streaming (SSE) responses are piped through unmodified
- Last N turns are NEVER pruned (protected turns)
- Atomic writes only (temp file + rename) for session files
