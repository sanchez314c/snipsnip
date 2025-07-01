#!/usr/bin/env bash
# Install snipsnip hooks into Claude Code
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(dirname "$SCRIPT_DIR")"
HOOKS_DIR="${HOME}/.claude/hooks"

echo "Installing snipsnip hooks..."

# Copy hook script
mkdir -p "$HOOKS_DIR"
cp "$PROJECT_DIR/hooks/snipsnip-janitor.sh" "$HOOKS_DIR/"
chmod +x "$HOOKS_DIR/snipsnip-janitor.sh"

echo "Hook script installed to: $HOOKS_DIR/snipsnip-janitor.sh"
echo ""
echo "To complete installation, add the following to ~/.claude/settings.json hooks section:"
echo ""
echo '  "hooks": {'
echo '    "PostToolUse": ['
echo '      {'
echo '        "matcher": "Read|Bash|Grep|Glob|Task",'
echo '        "hooks": ['
echo '          {'
echo '            "type": "command",'
echo '            "command": "~/.claude/hooks/snipsnip-janitor.sh"'
echo '          }'
echo '        ]'
echo '      }'
echo '    ]'
echo '  }'
echo ""
echo "Done."
