# Changelog

All notable changes to SnipSnip will be documented in this file.

## [0.5.1] - 2026-03-14 — Forensic Audit Fixes

### Security
- **HIGH-001** — CORS: Changed `Access-Control-Allow-Origin: *` to `http://localhost` on `/api/stats`, `/api/stats/stream`, `/api/health` to prevent cross-origin stats exfiltration. Added `Cache-Control: no-store` and `X-Content-Type-Options: nosniff`.
- **HIGH-002** — File lock TOCTOU: Replaced PID-signalling stale detection with mtime-based detection (30s threshold). Stale lock removal now handles concurrent `ENOENT` gracefully. Added retry jitter to prevent thundering-herd.
- **HIGH-003** — Session ID extraction: Fixed to use `originalBody` (pre-prune buffer) instead of fragile `chunks[0]` reconstruction. Added typed narrowing for `metadata.session_id`.

### Fixed (MEDIUM)
- **MEDIUM-001** — `processHookEvent` stub: Added input validation for `session_id` and `transcript_path`; explicit log that janitor mode is not yet active.
- **MEDIUM-002** — `installHook` now verifies `HOOK_SOURCE` exists (via `access()`) before mutating anything.
- **MEDIUM-003** — `installHook` / `uninstallHook` now write settings atomically (temp+rename) and create a `.snipsnip-pre-install.bak` backup before modification.
- **MEDIUM-004** — `writeSession` in `session-parser.ts` now acquires an exclusive file lock before writing; returns `boolean` on lock failure instead of silently racing.
- **MEDIUM-005** — Config loader env override merge bug: `SNIPSNIP_UPSTREAM`-only override no longer drops `SNIPSNIP_PORT`. Added `Number.isNaN` validation for PORT and TOKEN_BUDGET env vars.
- **MEDIUM-006** — `StatsStore.bySession` capped at `MAX_SESSIONS_TRACKED = 500` (evicts oldest on overflow) to prevent unbounded memory growth.
- **MEDIUM-007** — `StatsStore.initialize()` is now idempotent via `initPromise` guard — safe to call concurrently.
- **MEDIUM-008** — `SSEEmitter.sendTo()` wrapped in try/catch; write errors remove the dead client rather than propagating.

### Fixed (LOW)
- **LOW-001** — `DeduplicateReads` now uses `structuredClone(context.messages)` for consistency with all other stages.
- **LOW-002** — `RemoveFailed` now uses `structuredClone(context.messages)` (was reference assignment).
- **LOW-003** — `summarize-files.ts` `extractLineNumbers`: Added zero-length match infinite-loop guard, `Number.isNaN` checks, range validation.
- **LOW-004** — CLI `stats` command: removed non-null assertion on `lt.lastEventAt`, added explicit null guard.
- `BudgetEnforcer` while loop: Added `prevLength` sentinel to prevent infinite loop on pathological input.
- `index.ts`: Added type annotation for `opts` in start command; CLI arg validation with warning logs on invalid values.
- `hooks/snipsnip-janitor.sh`: Added `command -v jq` and `command -v socat` availability checks before use; removed `-e` from `set` flags to prevent hook from crashing Claude Code on tool failures.

### Dependencies
- Upgraded `vitest` 2.x → 4.1.0 (breaking) to fix transitive `esbuild`/`vite` MODERATE vulnerabilities
- Fixed `flatted` HIGH vulnerability (GHSA-25h7-pfq9-p65f) via `npm audit fix`
- Fixed `minimatch` HIGH vulnerabilities (3x ReDoS) via `npm audit fix`
- Fixed `rollup` HIGH path traversal (GHSA-mw96-cpmx-2vgc) via `npm audit fix`
- Fixed `ajv` MODERATE ReDoS via `npm audit fix`
- **Final state: `found 0 vulnerabilities`**

### Other
- Removed unused `rawBodyToString` helper from `server.ts`
- Renamed internal `statsStore` module-level var to `_statsStore` and replaced direct export with `getStatsStore()` accessor to eliminate the mutable live binding export anti-pattern
- Added `parseSession` explicit error logging (previously silently swallowed all fs errors)
- Signal handlers (`SIGINT`/`SIGTERM`) now use `void shutdown()` annotation to satisfy TS strict mode
- Added `AUDIT_REPORT.md` with full forensic findings and remediation log

## [0.5.0] - 2026-02-16 18:15

### Added
- **Dashboard UI** (`/dashboard`) — Dark-themed real-time web dashboard with Chart.js charts, served on same proxy port (7847)
- **Stats Persistence** — JSONL append log (`~/.config/snipsnip/stats.jsonl`) + periodic JSON aggregate snapshot (`stats-aggregate.json`)
- **SSE Live Updates** — Server-Sent Events stream at `/api/stats/stream` pushes every pruning event to connected browsers
- **API Endpoints** — `GET /api/stats` (JSON aggregate), `GET /api/stats/stream` (SSE), `GET /api/health` (uptime + stats summary)
- **CLI Stats Command** — `snipsnip stats` displays terminal summary with model/stage breakdowns
- **Cost Estimation** — Per-model pricing (Opus $15/M, Sonnet $3/M, Haiku $0.80/M) applied to token savings
- **Dashboard Config** — `dashboard.enabled` in config schema (default: `true`)

### New Files
- `src/dashboard/types.ts` — `DashboardLogEntry`, `AggregateStats` interfaces
- `src/dashboard/pricing.ts` — Anthropic model pricing constants, `estimateCostSaved()`
- `src/dashboard/stats-store.ts` — `StatsStore` class with JSONL persistence + in-memory aggregation
- `src/dashboard/sse-emitter.ts` — SSE connection manager
- `src/dashboard/api-routes.ts` — Dashboard HTTP route handler
- `src/dashboard/dashboard-html.ts` — Complete inline HTML/CSS/JS dashboard page

### Modified
- `src/proxy/server.ts` — Integrated `StatsStore`, `SSEEmitter`, dashboard route dispatch, snapshot save on shutdown
- `src/proxy/interceptor.ts` — Added `model: string` to `InterceptResult`
- `src/config/schema.ts` — Added `DashboardConfigSchema` to `AppConfigSchema`
- `src/config/defaults.ts` — Added `dashboard: { enabled: true }` to defaults
- `src/index.ts` — Implemented `stats` CLI command with colored terminal output

---

## [Unreleased] - 2026-02-16 03:15

### Added
- `RED-TEAM-BUSINESS.md` — Comprehensive red team analysis covering legal, technical, and business risks
- `FINANCIAL-ONESHEET.md` — Financial projections for customer savings (small/medium/Fortune 500) and SnipSnip revenue
- `GTM-PLAYBOOK.md` — 8-week go-to-market execution playbook with week-by-week timeline, community infiltration plan, launch sequence (HN → PH → Reddit), influencer targets, pricing structure, enterprise roadmap, and budget

### Key Findings (Red Team)
- **Legal**: Proxy pattern is officially supported by Anthropic (documented gateway pattern). Low risk of legal action.
- **Technical**: Prompt caching interaction is a critical gap — SnipSnip could break cache prefixes and hurt users. Token counting needs `/v1/messages/count_tokens` integration.
- **Business**: Addressable market is ~700K-1.4M users (not 24M) — Cursor/Windsurf users are unreachable. Subscription users don't save money, only API-billed teams do.
- **Discovery**: Quality improvement effect (signal-to-noise ratio) is the key differentiator for subscription users.

## [0.4.0] - 2026-02-16 01:15

### MILESTONE — First Live Test PASSED

**Live Test #001**: Full codebase audit of BetterClaw (22,701 lines) through SnipSnip proxy.

**Results**:
- 83 API calls intercepted, 34 triggered pruning
- Peak: 400,583 tokens → 104,392 tokens (79.4% reduction)
- Overall: 63.6% token reduction, $91.42 cost saved in 10 minutes
- Average pruning latency: 39ms
- Zero errors, session completed successfully, no auto-compact triggered

### Fixed
- **BUG-001** (Critical): URL matching in `server.ts` used strict equality (`=== '/v1/messages'`) but Claude Code sends `/v1/messages?beta=true`. Query string caused interceptor to never fire. Fixed by splitting URL on `?` before path matching.

### Changed
- Incoming request logging elevated from `debug` to `info` level for visibility
- Added `uncaughtException` and `unhandledRejection` handlers to proxy server

### Added
- `tests/LIVE-TEST-001.md` — Complete test report with timeline, stage breakdown, cost analysis
- `tests/LIVE-TEST-001-data.json` — Machine-readable test data (34 pruning events)
- `tests/live-test-001-raw.log` — Raw proxy log output from test session

## [0.3.0] - 2026-02-16 00:30

### Changed — Project Rebrand
- **Renamed project from `cc-pruner` to `SnipSnip`** — new brand identity for SaaS commercialization
- Package name: `snipsnip` (npm), CLI binary: `snipsnip`
- Environment variables: `CC_PRUNER_*` → `SNIPSNIP_*`
- Config directory: `~/.config/cc-pruner/` → `~/.config/snipsnip/`
- Hook script: `cc-pruner-janitor.sh` → `snipsnip-janitor.sh`
- Internal pruning markers: `[cc-pruner: ...]` → `[snipsnip: ...]`
- All documentation, source code, and shell scripts updated

### Added
- `BUSINESS-PLAN.md` — Comprehensive SaaS business plan with market analysis, pricing strategy ($19/$39/$69 per seat), financial model, and go-to-market strategy
- 3-tier pricing: Starter (solo devs), Team (5-50 seats), Enterprise (50+ seats)
- Revenue projections: $360K → $2.1M → $7.2M ARR over 3 years
- Core value proposition: "3x subscription cost savings or you don't pay"

## [0.2.0] - 2026-02-15 23:45

### Fixed (Red Team — Kill Shots)
- **KS-1**: Created `message-repair.ts` stage (order 95) — 5-pass repair ensuring API message pairing invariants: orphaned tool_use/tool_result removal, empty message injection, alternation enforcement, strict tool pairing validation
- **KS-2**: Added forward-reference analysis to `summarize-files.ts` — scans subsequent messages for line number references ("line 47", "L47", ":47:", "lines 40-50") and preserves referenced lines as labeled excerpts during truncation

### Fixed (Red Team — Critical)
- **C-1**: Fixed variable shadowing in `server.ts` — renamed `path` to `reqPath`, moved to static imports
- **C-2**: Rewrote `protect-recent.ts` — now restores protected turns from `originalMessages` context instead of being a no-op
- **C-3**: Fixed `remove-failed.ts` — uses `getToolFingerprint()` (command, path, pattern) instead of tool name matching to prevent cross-operation false positives
- **C-4**: Implemented budget escalation in `pipeline.ts` — re-runs at increasing aggressiveness levels (up to 3 attempts) before emergency removal

### Fixed (Red Team — High)
- **H-1**: Rewrote `token-estimator.ts` — content-type-aware ratios (JSON 2.8, Code 3.2, Paths 3.0, Prose 4.0 chars/token) with 10% safety margin
- **H-2**: Added early-exit optimization in `interceptor.ts` — skip pipeline when under 50% budget utilization
- **H-3**: Fixed `compress-results.ts` — glob results now truncate to 20 paths with remainder count
- **H-5**: Removed unused `promisify` import from `file-lock.ts`

### Changed
- Added `originalMessages` to `PruningContext` interface in `types.ts`
- Pipeline stage count increased from 8 to 9 (added message-repair at order 95)
- Package.json now declares `"type": "module"` for ESM compatibility
- All stage constructors updated to match strict TypeScript compilation

## [0.1.0] - 2026-02-15 23:30

### Added
- Initial project scaffolding and architecture
- Comprehensive architecture documentation (ARCHITECTURE.md)
- TypeScript type definitions for Claude API messages and Claude Code session format
- Pruning pipeline framework with 8 pluggable stages:
  - DeduplicateReads: Remove duplicate file reads, keep latest
  - RemoveFailed: Remove failed tool attempts with successful retries
  - CompressResults: Compress Grep/Glob search results
  - TruncateBash: Truncate verbose bash output
  - SummarizeFiles: Truncate large file reads
  - CollapseSubagents: Collapse sub-agent (Task tool) outputs
  - ProtectRecent: Guard last N turns from pruning
  - BudgetEnforcer: Emergency oldest-message removal when over budget
- Token estimation module (character-based heuristic, ~3.75 chars/token)
- Configuration system with Zod schema validation
- Config loader with file + environment variable support
- HTTP proxy server scaffold (localhost-only, SSE passthrough)
- Request interceptor with pruning pipeline integration
- Session JSONL parser and atomic file writer
- PostToolUse hook handler for session janitor mode
- Pruning sidecar log for audit trail
- flock-compatible file locking utility
- CLI entry point with commander (start, stop, install-hook, uninstall-hook)
- Hook scripts for Claude Code integration
- Sample session fixture for testing
- Project roadmap with 6 implementation phases


## Documentation Standardization - 2026-03-14

- Standardized documentation to 27-file portfolio standard
- Created missing standard files (CODE_OF_CONDUCT.md, SECURITY.md, CLAUDE.md, AGENTS.md, VERSION_MAP.md, GitHub templates, 15 docs/ files)
- All documentation derived from actual source code analysis

