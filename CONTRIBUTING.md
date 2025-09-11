# Contributing to SnipSnip

Thanks for your interest in contributing. Here's what you need to know.

## Before You Start

SnipSnip is a TypeScript/Node.js project. You'll need Node.js 20+ and npm.

Clone and install:
```bash
git clone https://github.com/sanchez314c/snipsnip
cd snipsnip
npm install
```

Verify the build compiles clean:
```bash
npm run build
```

## Code Standards

**Language**: TypeScript strict mode (`noUnusedLocals`, `noUnusedParameters`, `noImplicitReturns`). The build will fail if you leave unused variables or unhandled code paths.

**Module system**: ESM (`"type": "module"` in package.json). All imports must use `.js` extension even for `.ts` source files (NodeNext module resolution).

**File size**: Keep files under 400 lines. If a pruning stage is growing past that, it probably needs a helper module.

**No mutations**: The pruning pipeline works by returning new `messages` arrays, never mutating in place. Keep it that way. The `structuredClone()` calls in the stages are intentional — don't remove them for performance without understanding the consequence.

**Error handling**: Every async function that touches the filesystem uses try/catch. Don't add silent swallowing — log with the pino logger at `warn` or `error` level with context.

## Adding a Pruning Stage

Each pruning stage lives in `src/pruning/stages/` and implements the `PruningStage` interface from `src/pruning/types.ts`:

```typescript
export interface PruningStage {
  name: string;      // used in logs and stats
  order: number;     // execution order in pipeline (lower = earlier)
  process(context: PruningContext): Promise<PruningResult>;
}
```

Stage order assignments:
- 10: deduplicate-reads
- 20: remove-failed
- 30: compress-search-results
- 40: truncate-bash
- 50: summarize-files
- 60: collapse-subagents
- 90: protect-recent
- 95: message-repair
- 100: budget-enforcer

Pick a number in the gap that makes sense for when your stage should run. Stages before 90 are "destructive" (remove/compress content). Stages 90+ are "repair/enforce" (restore invariants, enforce budget). Don't put destructive stages after 90.

Register your new stage in `src/pruning/pipeline.ts` where the stages array is constructed.

## Testing

Tests live in `tests/` and run with vitest:

```bash
npm run test:run
```

Watch mode for development:
```bash
npm test
```

The fixture at `tests/fixtures/sample-session.jsonl` provides a real Claude Code session format. Use it to build stage-specific test cases.

Every new pruning stage needs unit tests covering:
1. Normal operation — confirm tokens are actually saved
2. Disabled stage — confirm it returns the input unchanged
3. Edge case — empty messages array, messages under the size threshold
4. Idempotency — running the stage twice should produce the same result as running it once

## Pull Request Process

1. Fork the repo and create a feature branch (`git checkout -b feat/my-stage`)
2. Write tests before implementation (failing first, then passing)
3. Run `npm run typecheck` and `npm run build` — both must pass clean
4. Run `npm run test:run` — all tests must pass
5. Update `CHANGELOG.md` with your changes under `[Unreleased]`
6. Open a PR with a description of what the stage does and why it belongs in the pipeline

## Reporting Issues

Open a GitHub issue at https://github.com/sanchez314c/snipsnip/issues. Include:
- Node.js version (`node --version`)
- Claude Code version (`claude --version`)
- The proxy log output (run with `SNIPSNIP_LOG_LEVEL=debug`)
- Whether the issue is in proxy mode, janitor mode, or both

For security issues, see SECURITY.md — do not open a public issue.

## License

By contributing, you agree your work will be licensed under the MIT License.
