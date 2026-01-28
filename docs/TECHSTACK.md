# Tech Stack

| Technology | Version | Purpose |
|-----------|---------|---------|
| TypeScript | 5.5+ | Type-safe development |
| Node.js | 20+ | Runtime |
| commander | 12.x | CLI argument parsing |
| chalk | 5.x | Terminal colors |
| pino | 9.x | Structured logging |
| zod | 3.23+ | Configuration validation |
| vitest | 2.x | Testing framework |
| tsx | 4.x | TypeScript execution (dev) |
| eslint | 9.x | Linting |

## Architecture Choices
- Pure ESM (type: "module")
- Pluggable pruning stages via pipeline pattern
- Token estimation via character-based heuristics (no tokenizer dependency)
- SSE for real-time dashboard updates
