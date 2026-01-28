# Development

## Project Structure
```
snipsnip/
├── src/
│   ├── index.ts              # CLI entry (commander)
│   ├── proxy/
│   │   ├── server.ts         # HTTP proxy server
│   │   └── interceptor.ts    # Request/response interceptor
│   ├── pruning/
│   │   ├── pipeline.ts       # Pruning pipeline orchestrator
│   │   ├── token-estimator.ts# Token counting
│   │   ├── types.ts          # Pruning types
│   │   └── stages/           # Pluggable pruning stages
│   ├── janitor/
│   │   ├── hook-handler.ts   # PostToolUse hook install/uninstall
│   │   ├── file-writer.ts    # Session file rewriter
│   │   └── pruning-log.ts    # Pruning decision log
│   ├── claude/
│   │   ├── session-parser.ts # JSONL session parsing
│   │   ├── message-types.ts  # Message type definitions
│   │   └── tool-types.ts     # Tool call types
│   ├── dashboard/
│   │   ├── api-routes.ts     # Stats API
│   │   ├── sse-emitter.ts    # Server-sent events
│   │   ├── stats-store.ts    # Statistics aggregation
│   │   ├── pricing.ts        # Token cost calculations
│   │   ├── dashboard-html.ts # Dashboard UI
│   │   └── types.ts          # Dashboard types
│   ├── config/
│   │   └── loader.ts         # Configuration loading
│   └── utils/
│       ├── logger.ts         # pino logger
│       └── file-lock.ts      # File locking
├── tests/
├── package.json
└── tsconfig.json
```

## Commands
```bash
npm run dev        # Watch mode (tsx)
npm run build      # TypeScript compile
npm test           # vitest
npm run lint       # eslint
npm run typecheck  # tsc --noEmit
```
