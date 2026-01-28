# Development Workflow

## Branching

- `main` - Primary development branch

## Development Setup

```bash
git clone https://github.com/sanchez314c/snipsnip.git
cd snipsnip
npm install
```

Start in dev mode (auto-reload on changes):

```bash
npm run dev
```

## Adding a Pruning Stage

1. Create a new file in `src/pruning/stages/` following the naming convention (`kebab-case.ts`)
2. Implement the `PruningStage` interface from `src/pruning/types.ts`:
   - Set `name` (used in logs and stats)
   - Set `order` (determines execution order; existing stages use 10, 20, 30, ... 100)
   - Implement `process(context: PruningContext): Promise<PruningResult>`
3. Import and add the stage to the pipeline in `src/pruning/pipeline.ts`
4. Add corresponding configuration in `src/config/schema.ts` if the stage has tunable parameters
5. Write tests in `tests/`

Key rules for stages:
- Always `structuredClone(context.messages)` before mutating
- Return `PruningResult` with accurate `tokensSaved`, `blocksModified`, `blocksRemoved`
- Respect `context.config.stages.*` enable flags
- Early-return if the stage has nothing to do

## Testing

```bash
npm test           # Watch mode
npm run test:run   # Single run
```

Test fixtures are in `tests/fixtures/`. The `sample-session.jsonl` file provides a realistic session for integration tests.

## Type Checking

```bash
npm run typecheck
```

## Linting

```bash
npm run lint
```

## Building

```bash
npm run build      # tsc -> dist/
npm run clean      # Remove dist/
```

## Commit Format

```
<type>: <description>

Types: feat, fix, refactor, docs, test, chore
```

Examples:
```
feat: add image block handling to token estimator
fix: prevent infinite loop in budget enforcer
refactor: extract tool fingerprinting to shared utility
```
