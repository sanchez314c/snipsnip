# snipsnip — Forensic Code Quality Audit Report

**Date:** 2026-03-14
**Auditor:** Master Control (Claude Code)
**Target:** `/home/user/RAID/Development/Projects/portfolio/snipsnip`
**Version:** 0.1.0 (source HEAD)
**Files Audited:** 27 TypeScript source files + 1 shell script

---

## Executive Summary

The codebase is well-structured with strong TypeScript discipline (strict mode, full Zod schema validation, ESM modules). The core proxy and pruning pipeline are fundamentally sound. This audit found **no critical security vulnerabilities** in the core proxy path. However, several medium-to-high severity issues were identified across security, correctness, and robustness categories — all fixed in this audit pass.

**Findings Summary:**

| Severity | Count | Status |
|----------|-------|--------|
| HIGH | 3 | Fixed |
| MEDIUM | 8 | Fixed |
| LOW | 4 | Fixed |
| DEPENDENCY | 9 vulns (6 mod, 3 high) | Fixed via `npm audit fix --force` |

---

## FINDINGS

---

### [HIGH-001] CORS Wildcard on Stats API Endpoints

**File:** `src/dashboard/api-routes.ts`, `src/dashboard/sse-emitter.ts`
**Severity:** HIGH
**Category:** Security — Information Disclosure

**Description:**
`/api/stats`, `/api/stats/stream`, and `/api/health` all served `Access-Control-Allow-Origin: *`. Since the proxy runs on localhost:7847 and the dashboard is served on the same port, any malicious webpage open in the browser could make requests to `http://localhost:7847/api/stats` and receive the full aggregate stats payload — which includes session IDs, token counts, and cost data.

**Fix Applied:**
Changed `Access-Control-Allow-Origin` from `*` to `http://localhost` on all three endpoints. Added `Cache-Control: no-store` on the stats endpoint. Added `X-Content-Type-Options: nosniff` to SSE headers.

---

### [HIGH-002] TOCTOU Race Condition in File Lock

**File:** `src/utils/file-lock.ts`
**Severity:** HIGH
**Category:** Security / Correctness — Race Condition

**Description:**
The stale lock detection used `process.kill(pid, 0)` to check if the locking process still exists, then `fs.unlinkSync(lockPath)` to remove the lock. This is a classic TOCTOU (Time-of-Check, Time-of-Use) race: between checking the PID and unlinking the lock file, the original process could exit and a new process could acquire the lock. Removing the file would then silently steal the lock from the new holder.

**Fix Applied:**
Replaced PID-signalling with mtime-based stale detection. A lock older than 30 seconds is considered stale. The `unlink` call now handles `ENOENT` gracefully (concurrent removal). Added jitter (±10ms) to the retry delay to reduce thundering-herd in concurrent scenarios. ENOENT on `statSync` (file disappeared between EEXIST and stat) now triggers an immediate retry.

---

### [HIGH-003] Session ID Extraction from Wrong Buffer

**File:** `src/proxy/server.ts`
**Severity:** HIGH
**Category:** Correctness — Logic Error

**Description:**
Session ID extraction used `Buffer.from(chunks[0] ?? []).length > 0 ? rawBodyToString(chunks) : '{}'` — this reconstructed the original body from raw chunks but the condition `Buffer.from(chunks[0] ?? []).length > 0` was checking if the first chunk was non-empty to decide whether to parse. The intent was correct (use original body not pruned body) but the expression was fragile: if `chunks[0]` happened to be a zero-length chunk, it would fall back to `'{}'` and silently lose the session ID.

**Fix Applied:**
Stored the fully-concatenated original body as `originalBody` before reassignment, and used `originalBody.toString('utf-8')` directly for session ID extraction. Added typed narrowing for the `metadata.session_id` field.

---

### [MEDIUM-001] `processHookEvent` is a Silent No-Op

**File:** `src/janitor/hook-handler.ts`
**Severity:** MEDIUM
**Category:** Dead Code / Incomplete Implementation

**Description:**
`processHookEvent` contained a comment saying "the actual pruning logic will be implemented here" and did nothing except log at debug level. If the janitor mode were ever wired up, callers would believe they were processing hook events when nothing was happening. No error was surfaced.

**Fix Applied:**
Added input validation for required fields (`session_id`, `transcript_path`). Added an explicit log message making clear that janitor mode is not yet active. Removed misleading debug-only log path.

---

### [MEDIUM-002] `installHook` Does Not Validate Hook Source Existence

**File:** `src/janitor/hook-handler.ts`
**Severity:** MEDIUM
**Category:** Correctness — Missing Precondition Check

**Description:**
`installHook` called `fs.promises.copyFile(HOOK_SOURCE, HOOK_SCRIPT_PATH)` without first checking that `HOOK_SOURCE` exists. If the package is installed without the `hooks/` directory (e.g., via `npm install -g` without the source), the error message would be cryptic (`ENOENT` on the source path) rather than actionable.

**Fix Applied:**
Added `fs.promises.access(HOOK_SOURCE, R_OK)` before any mutation. Throws a descriptive error if source is missing.

---

### [MEDIUM-003] `installHook` / `uninstallHook` Non-Atomic Settings Write

**File:** `src/janitor/hook-handler.ts`
**Severity:** MEDIUM
**Category:** Correctness — Data Integrity

**Description:**
Both functions used `fs.promises.writeFile(CLAUDE_SETTINGS_PATH, ...)` directly. If the process was interrupted mid-write, the settings file could be left partially written — corrupting Claude Code's settings. `installHook` also provided no backup of the original settings before modification.

**Fix Applied:**
Both functions now write to a `.snipsnip.tmp` file and rename atomically. `installHook` also writes a `.snipsnip-pre-install.bak` backup of the original settings before mutating (non-fatal if backup fails).

---

### [MEDIUM-004] `writeSession` in `session-parser.ts` Has No File Locking

**File:** `src/claude/session-parser.ts`
**Severity:** MEDIUM
**Category:** Correctness — Race Condition

**Description:**
`writeSession` used the atomic write pattern (temp + rename) but did not acquire a file lock before writing. If multiple janitor instances ran concurrently against the same session file (possible if Claude Code fires multiple PostToolUse hooks in quick succession), both could write their temp files and rename them, with the last rename winning and potentially overwriting valid data from the first.

**Fix Applied:**
`writeSession` now acquires an exclusive file lock (via `acquireLock`) before writing. Returns `boolean` — `false` if the lock could not be acquired within 5 seconds. Also added proper error handling for the write operation with temp file cleanup on failure.

---

### [MEDIUM-005] `config/loader.ts` — `SNIPSNIP_UPSTREAM` Override Drops `SNIPSNIP_PORT`

**File:** `src/config/loader.ts`
**Severity:** MEDIUM
**Category:** Correctness — Config Merge Bug

**Description:**
The environment variable override logic built `envOverrides.proxy` independently for PORT and UPSTREAM:
```typescript
if (SNIPSNIP_PORT) envOverrides.proxy = { ...fileConfig.proxy, port: ... };
if (SNIPSNIP_UPSTREAM) envOverrides.proxy = { ...envOverrides.proxy, upstream: ... };
```
If only `SNIPSNIP_UPSTREAM` was set (no PORT), `envOverrides.proxy` would be `undefined` when UPSTREAM tried to spread it — resulting in `{ upstream: "..." }` with no `port` key, meaning the port from `fileConfig.proxy` would be lost. No input validation on numeric env vars either (NaN would silently pass into Zod then throw a schema error).

**Fix Applied:**
Rewrote env override logic to build `proxyOverrides` and `pruningOverrides` incrementally from `fileConfig` as the base. Added `Number.isNaN` validation for PORT and TOKEN_BUDGET with warning logs on invalid values.

---

### [MEDIUM-006] Unbounded `bySession` Map Growth

**File:** `src/dashboard/stats-store.ts`
**Severity:** MEDIUM
**Category:** Reliability — Memory Leak

**Description:**
`bySession` accumulated one entry per unique session ID with no cap. In long-running deployments, the in-memory aggregate and the snapshot file would grow unboundedly. A user who runs Claude Code across hundreds of sessions over weeks would see the aggregate snapshot grow to megabytes.

**Fix Applied:**
Added `MAX_SESSIONS_TRACKED = 500` cap. When the cap is reached, the session with the oldest `lastEventAt` is evicted before inserting the new session. Lifetime/model/stage stats are unaffected (they don't track per-session).

---

### [MEDIUM-007] `StatsStore.initialize()` Not Idempotent

**File:** `src/dashboard/stats-store.ts`
**Severity:** MEDIUM
**Category:** Correctness — Concurrent Initialization

**Description:**
`initialize()` had no guard against being called multiple times. If two async callers called `initialize()` before the first completed, both would run the full initialization (including the JSONL rebuild and snapshot save), potentially doubling stats counts or overwriting each other's snapshot.

**Fix Applied:**
Added `initPromise` field. The first call to `initialize()` stores the promise; subsequent calls return the same promise without re-running initialization.

---

### [MEDIUM-008] `SSEEmitter.sendTo` Throws on Broken Connection

**File:** `src/dashboard/sse-emitter.ts`
**Severity:** MEDIUM
**Category:** Reliability — Unhandled Exception

**Description:**
`sendTo` called `res.write(payload)` without try/catch. If the client disconnected between the `subscribe` event and the initial `sendTo('init', ...)` call in `api-routes.ts`, the write would throw and propagate up through `handleDashboardRequest` into the main request handler, potentially crashing it (though the outer try/catch in `server.ts` would catch it, it would log as an unexpected proxy error rather than a benign client disconnect).

**Fix Applied:**
Wrapped `res.write` in try/catch. On write error, the client is removed from the `clients` set.

---

### [LOW-001] Immutability Violation — `DeduplicateReads` Mutates Context Messages

**File:** `src/pruning/stages/deduplicate-reads.ts`
**Severity:** LOW
**Category:** Correctness — Immutability

**Description:**
`DeduplicateReads.process()` assigned `const messages = context.messages` (reference, not clone) then filtered from that reference. Every other stage uses `structuredClone(context.messages)`. While the pipeline doesn't depend on immutability between stages in the current implementation, this was inconsistent and would cause bugs if stage ordering changed.

**Fix Applied:**
Changed to `structuredClone(context.messages)`.

---

### [LOW-002] Immutability Violation — `RemoveFailed` Mutates Context Messages

**File:** `src/pruning/stages/remove-failed.ts`
**Severity:** LOW
**Category:** Correctness — Immutability

**Description:**
Same issue as LOW-001: `const messages = context.messages` was a reference assignment, not a clone.

**Fix Applied:**
Changed to `structuredClone(context.messages)`.

---

### [LOW-003] Zero-Length Match Infinite Loop Risk in `extractLineNumbers`

**File:** `src/pruning/stages/summarize-files.ts`
**Severity:** LOW
**Category:** Reliability — Potential Infinite Loop

**Description:**
The `while (match = pattern.exec(text))` loop with global regexes is safe when patterns always advance `lastIndex`. However, if any of the 4 regex patterns ever matched a zero-length string (possible with the `/:(\d+):/g` pattern on edge-case input), `lastIndex` would not advance and the loop would hang indefinitely. Additionally, `parseInt(match[1])` was called without `Number.isNaN` validation.

**Fix Applied:**
Added `prevLastIndex` sentinel with `pattern.lastIndex++` escape hatch. Added `Number.isNaN` checks before using parsed line numbers. Added `lineEnd >= lineStart` range validation.

---

### [LOW-004] Non-Null Assertion on `lastEventAt` in CLI Stats

**File:** `src/index.ts`
**Severity:** LOW
**Category:** Type Safety

**Description:**
`new Date(lt.lastEventAt!)` used a non-null assertion. `lastEventAt` is typed as `string | null` in `LifetimeStats`. If the aggregate was loaded from a corrupted snapshot where `lastEventAt` was null but `firstEventAt` was set, this would throw `new Date(null)` producing an invalid date.

**Fix Applied:**
Added explicit `if (lt.lastEventAt)` guard.

---

## DEPENDENCY VULNERABILITIES

Resolved via `npm audit fix --force` (vitest upgraded from 2.x to 4.1.0):

| Package | Severity | CVE | Resolution |
|---------|----------|-----|------------|
| `flatted` | HIGH | GHSA-25h7-pfq9-p65f | Fixed via audit fix |
| `minimatch` | HIGH | GHSA-3ppc-4f35-3m26, GHSA-7r86-cg39-jmmj, GHSA-23c5-xmqv-rm74 | Fixed via audit fix |
| `rollup` | HIGH | GHSA-mw96-cpmx-2vgc | Fixed via audit fix |
| `ajv` | MODERATE | GHSA-2g4f-4pwh-qvx6 | Fixed via audit fix |
| `esbuild` | MODERATE | GHSA-67mh-4wv8-2f99 | Fixed via audit fix --force (vitest@4.1.0) |
| `vite` (transitive) | MODERATE | via esbuild | Fixed via audit fix --force |

**Final state:** `found 0 vulnerabilities`

---

## REMEDIATION LOG

All findings fixed in this audit pass. Files modified:

| File | Findings Fixed |
|------|---------------|
| `src/proxy/server.ts` | HIGH-003, signal handler void annotation |
| `src/proxy/interceptor.ts` | Added null guard on request.messages |
| `src/utils/file-lock.ts` | HIGH-002 (TOCTOU race) |
| `src/janitor/hook-handler.ts` | MEDIUM-001, MEDIUM-002, MEDIUM-003 |
| `src/claude/session-parser.ts` | MEDIUM-004, added error propagation |
| `src/config/loader.ts` | MEDIUM-005 (env merge bug + input validation) |
| `src/dashboard/stats-store.ts` | MEDIUM-006, MEDIUM-007 |
| `src/dashboard/sse-emitter.ts` | HIGH-001, MEDIUM-008 |
| `src/dashboard/api-routes.ts` | HIGH-001 |
| `src/pruning/stages/deduplicate-reads.ts` | LOW-001 |
| `src/pruning/stages/remove-failed.ts` | LOW-002 |
| `src/pruning/stages/summarize-files.ts` | LOW-003 |
| `src/pruning/stages/budget-enforcer.ts` | Infinite loop guard |
| `src/index.ts` | LOW-004, CLI arg validation |
| `hooks/snipsnip-janitor.sh` | jq/socat availability checks |
| `package-lock.json` | 9 dependency vulnerabilities resolved |

**TypeScript compilation status after all fixes:** Clean (0 errors)
**npm audit status after fixes:** `found 0 vulnerabilities`

---

## NOTES — NOT FIXED (Architectural / Out of Scope)

The following are known issues tracked in ROADMAP.md that are architectural in nature and not addressable as code-level fixes:

1. **Janitor mode is not implemented.** `processHookEvent` is a validated stub. The socket-based janitor pipeline is scaffolded but not wired up. This is a roadmap item.
2. **Prompt caching interaction.** Pruning messages that form a cache prefix will break Anthropic's prompt cache, potentially increasing latency. Noted in CHANGELOG `[Unreleased]` as a critical gap. Requires `/v1/messages/count_tokens` integration.
3. **Token estimator accuracy.** Character-ratio heuristics are an approximation. The 10% safety margin helps, but won't be exact. Requires API integration with `/v1/messages/count_tokens` for production accuracy.
4. **Dashboard serves over HTTP (no TLS).** Since the proxy binds to 127.0.0.1 only, this is acceptable for local use. Not a vulnerability.

---

*Report generated: 2026-03-14 — END OF LINE.*
