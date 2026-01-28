# Deployment

## Install from npm (planned)

```bash
npm install -g snipsnip
```

## Install from Source

```bash
git clone https://github.com/sanchez314c/snipsnip.git
cd snipsnip
npm install
npm run build
npm link
```

After `npm link`, the `snipsnip` command is available system-wide.

## Integration with Claude Code

### Proxy Mode (recommended)

Start the proxy in a separate terminal or as a background process:

```bash
snipsnip start
```

Then launch Claude Code through the proxy:

```bash
ANTHROPIC_BASE_URL=http://localhost:7847 claude
```

Or set it in your shell profile:

```bash
# Add to ~/.bashrc or ~/.zshrc
export ANTHROPIC_BASE_URL=http://localhost:7847
```

### Hook Mode (session janitor)

Install the PostToolUse hook:

```bash
snipsnip install-hook
```

This modifies `~/.claude/settings.json` to add hooks for Read, Bash, Grep, Glob, and Task tools. Hook mode optimizes the session JSONL file on disk for resumed sessions.

### Combined Mode

Both proxy and hook modes can run simultaneously. The proxy handles live context pruning while the hook optimizes the persistent session file.

## Running as a Service

For always-on usage, create a systemd user service:

```bash
mkdir -p ~/.config/systemd/user/

cat > ~/.config/systemd/user/snipsnip.service << 'EOF'
[Unit]
Description=SnipSnip Context Pruner Proxy
After=network.target

[Service]
Type=simple
ExecStart=/usr/local/bin/snipsnip start
Restart=on-failure
RestartSec=5

[Install]
WantedBy=default.target
EOF

systemctl --user daemon-reload
systemctl --user enable snipsnip
systemctl --user start snipsnip
```

## Verifying the Installation

```bash
# Check proxy is running
curl http://localhost:7847/api/health

# Check stats
snipsnip stats

# Check dashboard
open http://localhost:7847/dashboard
```

## Uninstalling

```bash
# Remove hook
snipsnip uninstall-hook

# Remove global link
npm unlink -g snipsnip

# Remove config data
rm -rf ~/.config/snipsnip/

# Remove systemd service (if installed)
systemctl --user stop snipsnip
systemctl --user disable snipsnip
rm ~/.config/systemd/user/snipsnip.service
```
