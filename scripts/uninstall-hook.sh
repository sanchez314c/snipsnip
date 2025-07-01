#!/usr/bin/env bash
# Remove snipsnip hooks from Claude Code
set -euo pipefail

HOOKS_DIR="${HOME}/.claude/hooks"
HOOK_FILE="$HOOKS_DIR/snipsnip-janitor.sh"

if [ -f "$HOOK_FILE" ]; then
  rm "$HOOK_FILE"
  echo "Removed: $HOOK_FILE"
else
  echo "Hook not found: $HOOK_FILE"
fi

echo ""
echo "Remember to also remove the snipsnip entries from ~/.claude/settings.json hooks section."
echo "Done."
