# API Reference

## CLI Commands

### `snipsnip start`

Start the pruning proxy server.

```bash
snipsnip start [options]
```

**Options:**

| Flag | Default | Description |
|------|---------|-------------|
| `-p, --port <port>` | `7847` | Local proxy port (1024-65535) |
| `-c, --config <path>` | `~/.config/snipsnip/config.json` | Config file path |
| `--aggressiveness <level>` | `moderate` | Pruning level: `gentle`, `moderate`, `aggressive`, `extreme` |
| `--token-budget <tokens>` | `180000` | Target token budget for the context window |
| `--dry-run` | `false` | Log what would be pruned without modifying requests |

**Usage:**

```bash
# Start with defaults
snipsnip start

# Start on custom port with aggressive pruning
snipsnip start --port 9000 --aggressiveness aggressive

# Dry run to see what would be pruned
snipsnip start --dry-run
```

### `snipsnip stop`

Send SIGTERM to a running proxy process. Uses the PID file at `~/.config/snipsnip/proxy.pid`.

```bash
snipsnip stop
```

### `snipsnip install-hook`

Install the PostToolUse session janitor hook into Claude Code's `~/.claude/settings.json`. Hooks are installed for: Read, Bash, Grep, Glob, Task.

Creates a backup of existing settings before modification.

```bash
snipsnip install-hook
```

### `snipsnip uninstall-hook`

Remove all snipsnip hook entries from Claude Code settings and delete the hook script.

```bash
snipsnip uninstall-hook
```

### `snipsnip stats`

Display lifetime pruning statistics from `~/.config/snipsnip/stats-aggregate.json`.

Shows: total requests, pruned/skipped counts, tokens saved, cost savings, per-model breakdown, top pruning stages.

```bash
snipsnip stats
```

## HTTP API

When the proxy is running, these endpoints are available.

### `POST /v1/messages`

Proxied to the Anthropic API. The messages array is intercepted and pruned before forwarding. Streaming (SSE) responses are piped through without modification. All other request fields (model, max_tokens, system, tools, etc.) pass through unchanged.

### `GET /dashboard`

HTML dashboard page with real-time charts and statistics. Requires `dashboard.enabled: true` in config (default).

### `GET /api/stats`

JSON aggregate snapshot of all pruning statistics.

**Response:**
```json
{
  "lifetime": {
    "totalRequests": 142,
    "totalPruned": 98,
    "totalSkipped": 44,
    "totalTokensSaved": 2450000,
    "totalCostSaved": 7.35
  },
  "byModel": { ... },
  "bySession": { ... },
  "byStage": { ... },
  "recentEvents": [ ... ]
}
```

### `GET /api/stats/stream`

Server-Sent Events stream for real-time dashboard updates.

**Events:**
- `init` - Full aggregate stats on connection
- `update` - Individual pruning event as it happens

### `GET /api/health`

Health check endpoint.

**Response:**
```json
{
  "status": "ok",
  "uptimeMs": 3600000,
  "uptimeHuman": "1h 0m",
  "sseClients": 1,
  "stats": {
    "totalRequests": 142,
    "totalTokensSaved": 2450000
  }
}
```

## Environment Variables

| Variable | Description | Example |
|----------|-------------|---------|
| `SNIPSNIP_PORT` | Override proxy port | `9000` |
| `SNIPSNIP_UPSTREAM` | Override upstream API URL | `https://api.anthropic.com` |
| `SNIPSNIP_AGGRESSIVENESS` | Override aggressiveness level | `aggressive` |
| `SNIPSNIP_TOKEN_BUDGET` | Override token budget | `200000` |
| `SNIPSNIP_LOG_LEVEL` | Log level | `debug`, `info`, `warn`, `error` |

## Configuration Schema

Config file: `~/.config/snipsnip/config.json`

See the [ARCHITECTURE](ARCHITECTURE.md) doc or `src/config/schema.ts` for the full Zod schema with all field types, defaults, and validation rules.

Priority order: CLI flags > environment variables > config file > schema defaults.
