#!/usr/bin/env bash
# snipsnip Session Janitor Hook
#
# Installed as a PostToolUse hook in Claude Code (~/.claude/settings.json).
# Receives hook event JSON via stdin and forwards it to the snipsnip
# janitor process for session file pruning.
#
# This script runs asynchronously (backgrounded by Claude Code)
# so it won't block the conversation.

set -uo pipefail
# NOTE: -e is intentionally omitted so individual failures don't kill the hook

# Read hook event from stdin
EVENT=$(cat)

# Require jq for JSON parsing
if ! command -v jq &>/dev/null; then
  exit 0  # jq not installed — silently skip
fi

# Extract transcript path for quick validation
TRANSCRIPT_PATH=$(echo "$EVENT" | jq -r '.transcript_path // empty' 2>/dev/null)

if [ -z "$TRANSCRIPT_PATH" ] || [ ! -f "$TRANSCRIPT_PATH" ]; then
  exit 0  # No transcript to process
fi

# Forward to snipsnip janitor (if running)
# The janitor listens on a Unix socket for hook events
SOCKET_PATH="${HOME}/.config/snipsnip/janitor.sock"

if [ -S "$SOCKET_PATH" ]; then
  if command -v socat &>/dev/null; then
    echo "$EVENT" | socat - UNIX-CONNECT:"$SOCKET_PATH" 2>/dev/null || true
  fi
fi

# Alternatively, run the pruner directly (slower but simpler)
# Uncomment the following if not using the socket-based approach:
# snipsnip prune-session --stdin <<< "$EVENT" 2>/dev/null || true
