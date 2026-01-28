# Troubleshooting

## Proxy won't start
- Check if port 7847 is already in use: `lsof -i :7847`
- Try a different port: `snipsnip start --port 8888`

## Claude Code not using the proxy
Ensure the environment variable is set before launching:
```bash
ANTHROPIC_BASE_URL=http://localhost:7847 claude
```

## Stats show no data
Start the proxy first and make some API calls. Stats are stored at `~/.config/snipsnip/stats-aggregate.json`.

## Hook installation fails
Check Claude Code settings location: `~/.claude/settings.json`. The hook must be registered in the `hooks.PostToolUse` array.

## TypeScript build errors
```bash
npm run typecheck  # See all type errors
npm run clean && npm run build  # Clean rebuild
```
