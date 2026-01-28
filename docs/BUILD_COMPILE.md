# Build and Compile

## Prerequisites

- Node.js 20.0.0+
- npm 10+

## Build Commands

```bash
# Full TypeScript build -> dist/
npm run build

# Type checking only (no output)
npm run typecheck

# Development mode (tsx with watch)
npm run dev

# Clean build artifacts
npm run clean
```

## Build Output

The `tsc` compiler outputs to `dist/` with the following structure:

```
dist/
  index.js              # CLI entry point (with shebang)
  index.d.ts            # Type declarations
  proxy/
    server.js
    interceptor.js
  pruning/
    pipeline.js
    token-estimator.js
    types.js
    stages/
      *.js
  config/
    loader.js
    schema.js
    defaults.js
  dashboard/
    *.js
  janitor/
    *.js
  claude/
    *.js
  utils/
    *.js
```

## TypeScript Configuration

- **Target**: ES2022
- **Module**: NodeNext (ESM)
- **Strict mode**: Enabled (all strict checks)
- **Declarations**: Generated with source maps
- **Unused checks**: `noUnusedLocals`, `noUnusedParameters`, `noImplicitReturns`, `noFallthroughCasesInSwitch`

## Binary

The `bin` field in package.json maps the `snipsnip` command to `dist/index.js`. After building:

```bash
# Link globally for development
npm link

# Or run directly
node dist/index.js start
```

## Prepublish

`npm run prepublishOnly` triggers a build automatically before `npm publish`.

## Run from Source

Platform-specific scripts are provided:

```bash
./run-source-linux.sh   # Linux
./run-source-mac.sh     # macOS
run-source-windows.bat  # Windows
```

These scripts install dependencies if missing and launch in development mode with tsx.
