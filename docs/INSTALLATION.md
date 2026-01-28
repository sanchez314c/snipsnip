# Installation

## Prerequisites

- **Node.js**: 20.0.0 or later
- **npm**: 10 or later
- **OS**: Linux, macOS, or Windows

## Install from Source

```bash
git clone https://github.com/sanchez314c/snipsnip.git
cd snipsnip
npm install
npm run build
```

To make the `snipsnip` command available globally:

```bash
npm link
```

## Install from npm (planned)

```bash
npm install -g snipsnip
```

## Configuration

SnipSnip works with zero configuration. Default settings are built into the code. To customize:

```bash
# Create config directory
mkdir -p ~/.config/snipsnip

# Create config file (optional, all fields have defaults)
cat > ~/.config/snipsnip/config.json << 'EOF'
{
  "proxy": {
    "port": 7847,
    "upstream": "https://api.anthropic.com"
  },
  "pruning": {
    "aggressiveness": "moderate",
    "tokenBudget": 180000,
    "protectedTurns": 5
  }
}
EOF
```

See [API.md](API.md) for the full configuration schema and environment variable overrides.

## Verify Installation

```bash
# Check version
snipsnip --version

# Start the proxy
snipsnip start

# In another terminal, check health
curl http://localhost:7847/api/health
```

## Post-Install: Claude Code Integration

```bash
# Option 1: Proxy mode (recommended)
ANTHROPIC_BASE_URL=http://localhost:7847 claude

# Option 2: Hook mode
snipsnip install-hook
```

## Troubleshooting

- **Permission errors**: Make sure `~/.config/snipsnip/` is writable
- **Port in use**: Change the port with `--port <number>` or `SNIPSNIP_PORT=<number>`
- **Node version**: Verify with `node --version` (must be 20+)
