# Learnings

## ANTHROPIC_BASE_URL Override
Claude Code respects the `ANTHROPIC_BASE_URL` environment variable, making transparent proxy integration possible without patching the CLI.

## Session File Format
Claude Code sessions are stored as JSONL at `~/.claude/projects/<project>/<session-id>.jsonl`. Each line is a message object with role and content blocks.

## Token Estimation
Character-based heuristics (roughly 4 chars per token for English) are fast and accurate enough for budget decisions. No need to load a tokenizer.

## Pluggable Stages
The pipeline pattern (ordered array of stage functions) makes it easy to add, remove, or reorder pruning strategies without touching the core orchestration logic.

## PostToolUse Hooks
Claude Code hooks receive JSON via stdin with session_id, transcript_path, tool_name, and tool_input. Output is ignored - hooks are side-effect only.
