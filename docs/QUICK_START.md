# Quick Start

Get SnipSnip running in under 2 minutes.

## 1. Install

```bash
git clone https://github.com/sanchez314c/snipsnip.git
cd snipsnip
npm install && npm run build
npm link
```

## 2. Start the Proxy

```bash
snipsnip start
```

You should see:
```
snipsnip proxy listening on port 7847
Dashboard: http://localhost:7847/dashboard
```

## 3. Connect Claude Code

In a new terminal:

```bash
ANTHROPIC_BASE_URL=http://localhost:7847 claude
```

That's it. SnipSnip now intercepts and prunes every API call automatically.

## 4. Monitor

Open the dashboard in a browser:
```
http://localhost:7847/dashboard
```

Or check stats from the CLI:
```bash
snipsnip stats
```

## 5. Customize (optional)

Increase aggressiveness for longer sessions:
```bash
snipsnip start --aggressiveness aggressive --token-budget 150000
```

Run a dry-run to see what would be pruned without actually pruning:
```bash
snipsnip start --dry-run
```

## 6. Stop

```bash
snipsnip stop
```
