# SnipSnip Implementation Plan

## Red Team Findings & Resolutions

This document tracks every issue identified during red team analysis and the concrete fix applied.

---

## KILL SHOT #1: API Message Pairing Invariant Violation

**Problem**: The Anthropic API enforces strict rules:
1. Messages MUST alternate user/assistant/user/assistant
2. Every `tool_use` in an assistant message MUST have a `tool_result` in the immediately following user message
3. Every `tool_result` MUST reference a `tool_use` from the preceding assistant message

Pruning stages remove tool_use/tool_result blocks, which can leave empty messages. Empty messages get dropped, breaking alternation. Orphaned tool_use without matching tool_result causes 400 errors.

**Fix**: New stage `message-repair.ts` (order: 95, runs after all pruning but before budget enforcer)
- Scans for orphaned `tool_use` blocks (no matching `tool_result` in next user message) → removes them
- Scans for orphaned `tool_result` blocks (no matching `tool_use` in preceding assistant message) → removes them
- Detects empty messages after block removal → injects placeholder text content
- Validates user/assistant alternation → merges or injects messages to fix sequence
- Removes adjacent same-role messages by merging their content arrays

**File**: `src/pruning/stages/message-repair.ts` (NEW)

---

## KILL SHOT #2: Pruning Destroys Conversational Coherence

**Problem**: If Claude reads a 200-line file, says "bug on line 47", then we truncate that read to first 20 + last 10 lines — line 47 is gone. Claude's own statement references content no longer in context.

**Fix**: Forward-reference analysis in `summarize-files.ts`
- Before truncating a file read, scan ALL subsequent messages for line number references
- Extract referenced line numbers from patterns like "line 47", "lines 40-50", ":47:", "L47"
- Build a set of "critical lines" that must be preserved
- Modified truncation: keep first N + last M + ALL critical referenced lines
- Critical lines are kept as labeled excerpts: `[Lines 45-50 preserved — referenced in conversation]`

**File**: `src/pruning/stages/summarize-files.ts` (MODIFIED)

---

## CRITICAL #1: Variable Shadowing in server.ts

**Problem**: Line 29 `const path = req.url ?? '/'` is shadowed by line 100 `const path = await import('node:path')`.

**Fix**: Move `fs`, `path`, `os` imports to top-level static imports. Rename the request URL variable to `reqPath`.

**File**: `src/proxy/server.ts` (MODIFIED)

---

## CRITICAL #2: ProtectRecent Is a No-Op

**Problem**: The protect-recent stage returns messages unchanged. No other stage checks `protectedTurns`.

**Fix**:
- Pipeline now passes `originalMessages` through the PruningContext
- `protect-recent.ts` compares the last N*2 messages (N turns = N user + N assistant) between current and original
- If any protected message was modified/removed, restore from original
- This is the definitive safety net — runs at order 90, after all pruning stages

**Files**: `src/pruning/types.ts` (MODIFIED — add `originalMessages` to PruningContext), `src/pruning/pipeline.ts` (MODIFIED — pass originals), `src/pruning/stages/protect-recent.ts` (REWRITTEN)

---

## CRITICAL #3: RemoveFailed Matches Wrong Operations

**Problem**: Matches on tool name only. A failed `Bash("npm test")` + successful `Bash("git status")` removes the test failure.

**Fix**: Compare a normalized fingerprint of the tool input, not just tool name. For Bash, compare the command string. For Read, compare file_path. For Grep/Glob, compare pattern. Only remove when both tool name AND key input parameters match.

**File**: `src/pruning/stages/remove-failed.ts` (MODIFIED)

---

## CRITICAL #4: Budget Escalation Never Implemented

**Problem**: The budget enforcer just drops messages. No escalation re-run.

**Fix**: Move escalation logic into the pipeline orchestrator:
- After full pipeline run, check if budget is met
- If not and aggressiveness < extreme, bump aggressiveness one level and re-run the pipeline
- Maximum 3 escalation attempts to prevent infinite loops
- Budget enforcer remains as emergency last-resort removal

**File**: `src/pruning/pipeline.ts` (MODIFIED)

---

## HIGH #1: Token Estimation Off by 40%+

**Problem**: Flat 3.75 chars/token for all content. JSON and code tokenize at ~2.5-3.2 chars/token.

**Fix**: Content-type-aware estimation:
- Plain English text: 4.0 chars/token
- Code (detected by indentation, brackets, semicolons): 3.2 chars/token
- JSON (detected by braces/brackets): 2.8 chars/token
- File paths: 3.0 chars/token
- Mixed/default: 3.5 chars/token
- Apply a 10% safety margin (round up) so we overestimate slightly rather than underestimate

**File**: `src/pruning/token-estimator.ts` (MODIFIED)

---

## HIGH #2: Proxy Latency on Every Request

**Problem**: Pipeline runs 8 stages even when messages are under budget with nothing to prune.

**Fix**: Early exit in interceptor:
- Estimate token count before entering pipeline
- If estimated tokens < 50% of budget, skip pipeline entirely (pass through)
- If estimated tokens < 80% of budget, run only deduplication and failed-removal (fast stages)
- Full pipeline only when approaching budget

**File**: `src/proxy/interceptor.ts` (MODIFIED)

---

## HIGH #3: compressGlobResult Doesn't Compress

**Problem**: Keeps all file paths, just adds a header line. Actually increases token count.

**Fix**: Implement real compression:
- Keep first 20 file paths
- If >20, truncate with count: `... and 47 more files`
- Group by directory when possible for further compression

**File**: `src/pruning/stages/compress-results.ts` (MODIFIED)

---

## HIGH #5: Unused Import

**Problem**: `import { promisify } from 'node:util'` in file-lock.ts is unused.

**Fix**: Remove the import.

**File**: `src/utils/file-lock.ts` (MODIFIED)

---

## Pipeline Stage Order (Final)

| Order | Stage | Purpose |
|-------|-------|---------|
| 10 | deduplicate-reads | Remove duplicate file reads |
| 20 | remove-failed | Remove failed attempts with successful retries |
| 30 | compress-results | Compress Grep/Glob output |
| 40 | truncate-bash | Truncate verbose bash output |
| 50 | summarize-files | Truncate large file reads (with forward-ref analysis) |
| 60 | collapse-subagents | Truncate sub-agent outputs |
| 90 | protect-recent | RESTORE any pruned recent turns from original |
| 95 | message-repair | FIX message alternation and tool pairing |
| 100 | budget-enforcer | Emergency oldest-message removal |

---

## Implementation Order

1. Update `PruningContext` type to include `originalMessages`
2. Update `pipeline.ts` — pass originals, add escalation loop
3. Create `message-repair.ts` — new consistency stage
4. Rewrite `protect-recent.ts` — actual restoration from originals
5. Fix `remove-failed.ts` — input fingerprint comparison
6. Fix `summarize-files.ts` — forward-reference analysis
7. Fix `compress-results.ts` — real glob compression
8. Fix `token-estimator.ts` — content-type-aware estimation
9. Fix `server.ts` — variable shadowing
10. Fix `interceptor.ts` — early exit optimization
11. Fix `file-lock.ts` — remove unused import
12. `npm install && tsc` — validate compilation
13. Update CHANGELOG.md

---

## Status

- [x] Plan written
- [x] Implementation complete (2026-02-15 23:45)
- [x] All 16 red team findings addressed
- [x] TypeScript compilation: CLEAN (0 errors)
- [x] POC ready for review
