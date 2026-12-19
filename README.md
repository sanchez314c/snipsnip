> **IN PROGRESS. USE AT YOUR OWN RISK.**
> This project is unfinished and changes without notice.

# SnipSnip

![TypeScript](https://img.shields.io/badge/TypeScript-007ACC?logo=typescript&logoColor=white)
![Node.js](https://img.shields.io/badge/Node.js-20%2B-339933?logo=node.js&logoColor=white)
![License](https://img.shields.io/badge/License-MIT-green.svg)
![Status](https://img.shields.io/badge/Status-Pre--Alpha-red)

**SnipSnip — Claude Code Context Pruner** — A real-time context window optimizer for Claude Code (Anthropic's CLI tool).

---

## Problem Statement

Claude Code conversations accumulate tokens exponentially. Every file read, search result, bash output, and tool call result consumes context window space. The built-in compaction mechanism is manual and lossy. Once the context window fills, historical context is irreversibly compressed and critical nuance is lost. There is no proactive mechanism to manage what stays in the context window.

As sessions grow, users face:
- Degraded response quality as context exceeds the model's effective reasoning window
- Forced manual compaction that destroys fine-grained details
- Token wastage on redundant or low-value data (duplicate file reads, failed tool attempts, verbose output)
- Inability to maintain long-running sessions without losing critical historical context

**SnipSnip** solves this by intelligently pruning low-value content in real-time, preserving semantic density while dramatically reducing token consumption.

---

## Solution

SnipSnip is a two-phase system that operates at different layers of the Claude Code execution pipeline:

### Phase 1: API Proxy (Real-Time Interception)

A local HTTP/HTTPS proxy server that sits between Claude Code and the Anthropic API. It intercepts the messages array before each API call and intelligently compresses it using configurable strategies:

**Compression Techniques:**
- **Tool Result Summarization**: Replace verbose tool_result blocks with compact summaries preserving essential information
- **Failed Attempt Removal**: Strip failed tool calls and their results (keep only successful execution paths)
- **File Read Deduplication**: Remove duplicate file reads across the session (keep only the latest version)
- **Bash Output Truncation**: Compress command output to exit codes plus essential lines (errors, warnings, final output)
- **Search Result Compression**: Collapse search results to filenames and key snippets
- **Sub-Agent Output Condensation**: Reduce sub-agent responses to key findings and decisions
- **Dynamic Aggressiveness**: Adjust compression intensity based on current token budget utilization

**Integration**: Claude Code already supports the `ANTHROPIC_BASE_URL` environment variable. Point it to the proxy and pruning happens transparently.

### Phase 2: Session Janitor (Persistent Optimization)

A PostToolUse hook that rewrites the session JSONL file after each tool call:
- Analyzes the full session transcript on disk
- Applies compression strategies to historical entries
- Benefits resumed sessions (`--resume` loads the optimized version)
- Operates independently of the proxy (can be used standalone)

Both phases use the same configurable pruning strategies and can operate independently or in tandem.

---

## Architecture

**Technology Stack:**
- Built with Node.js 20+ and TypeScript
- Proxy uses native `http`/`https` modules with streaming support
- Supports Server-Sent Events (SSE) for streaming API responses
- Zero external dependencies for core proxy logic

**Pluggable Pruning Strategies:**
- **Heuristic Mode**: Fast, rule-based compression using configurable patterns
- **LLM-Assisted Mode**: Optional integration with local Ollama models for intelligent summarization

**Configuration System:**
- JSON-based configuration with validation
- Per-strategy fine-tuning (aggressiveness, thresholds, preservation rules)
- Runtime strategy switching without restart

---

## Key Technical Details

**Claude Code Session Format:**
- Session files: `~/.claude/projects/<project>/<session-id>.jsonl`
- Format: JSONL (newline-delimited JSON) containing message objects
- Message structure: `{ role: "user"|"assistant", content: [text|tool_use|tool_result blocks] }`

**Hook Integration:**
- PostToolUse hooks receive JSON via stdin with: `session_id`, `transcript_path`, `tool_name`, `tool_input`
- Hook output is ignored (side-effect only: rewrite session file)

**API Override Mechanism:**
- Claude Code respects `ANTHROPIC_BASE_URL` environment variable
- Proxy forwards requests to upstream API after pruning
- Preserves headers, authentication, and streaming semantics

---

## Token Reduction Estimates

| Content Type | Typical Size | Reduction | Strategy |
|---|---|---|---|
| Full file reads | 2-50KB | ~80% | Keep summary + key lines (imports, exports, signatures) |
| Bash output | 1-30KB | ~70% | Exit code + last 10 lines + errors |
| Search results | 1-10KB | ~60% | Filenames + match snippets only |
| Failed tool attempts | 1-5KB | 100% | Remove entirely (keep only successful paths) |
| Duplicate file reads | 2-50KB each | 100% | Keep only latest version per file |
| Sub-agent outputs | 5-80KB | ~75% | Compress to findings and decisions |

**Conservative Overall Estimate**: 40-60% token reduction without meaningful context loss.

**Aggressive Mode Estimate**: 60-80% reduction (sacrifices some historical detail for maximum window preservation).

---

## Quick Start

**Status**: 🔴 Pre-Alpha — Architecture defined, implementation pending.

```bash
# Install globally
npm install -g snipsnip

# Start the API proxy
snipsnip start --port 7847

# Launch Claude Code through the proxy
ANTHROPIC_BASE_URL=http://localhost:7847 claude

# Or install the PostToolUse hook for session janitor mode
snipsnip install-hook

# Configure pruning strategies
snipsnip config edit
```

---

## Configuration

Default configuration location: `~/.config/snipsnip/config.json`

```json
{
  "proxy": {
    "port": 7847,
    "upstream": "https://api.anthropic.com",
    "enabled": true,
    "logLevel": "info"
  },
  "pruning": {
    "strategy": "heuristic",
    "aggressiveness": "moderate",
    "tokenBudget": 180000,
    "preserveLastNTurns": 5,
    "preserveSystemMessages": true
  },
  "strategies": {
    "fileReads": {
      "action": "summarize",
      "keepLines": 20,
      "prioritizePatterns": ["import", "export", "function", "class", "interface"]
    },
    "bashOutput": {
      "action": "truncate",
      "keepLastLines": 10,
      "preserveErrors": true,
      "preserveExitCode": true
    },
    "searchResults": {
      "action": "compress",
      "keepFilenames": true,
      "keepSnippets": true,
      "maxSnippetLength": 200
    },
    "failedTools": {
      "action": "remove",
      "keepLastFailurePerTool": false
    },
    "duplicateReads": {
      "action": "dedup",
      "keepLatest": true
    },
    "subAgentOutputs": {
      "action": "summarize",
      "preserveDecisions": true,
      "preserveErrors": true
    }
  },
  "ollama": {
    "enabled": false,
    "model": "llama3.2:3b",
    "endpoint": "http://localhost:11434",
    "timeout": 30000,
    "fallbackToHeuristic": true
  },
  "sessionJanitor": {
    "enabled": false,
    "runOnToolUse": true,
    "aggressivenessIncreaseThreshold": 150000
  }
}
```

### Configuration Options

**proxy**:
- `port`: Local port for the proxy server
- `upstream`: Anthropic API endpoint
- `enabled`: Master switch for proxy functionality

**pruning**:
- `strategy`: `"heuristic"` or `"ollama"` (LLM-assisted)
- `aggressiveness`: `"conservative"`, `"moderate"`, or `"aggressive"`
- `tokenBudget`: Target maximum tokens in context window (model's limit minus safety margin)
- `preserveLastNTurns`: Always keep the last N conversation turns uncompressed
- `preserveSystemMessages`: Never compress system messages or initial context

**strategies**: Per-content-type compression rules
- `action`: `"summarize"`, `"truncate"`, `"compress"`, `"remove"`, or `"dedup"`
- Content-type-specific options for fine-tuning

**ollama**: Optional LLM-assisted summarization
- `enabled`: Use local Ollama for intelligent compression
- `model`: Ollama model name (recommend: `llama3.2:3b` for speed)
- `fallbackToHeuristic`: Fall back to rule-based compression if Ollama fails

**sessionJanitor**: Hook-based persistent optimization
- `runOnToolUse`: Rewrite session file after each tool call
- `aggressivenessIncreaseThreshold`: Token count that triggers more aggressive pruning

---

## Implementation Roadmap

### Phase 1: Core Proxy
- [ ] HTTP/HTTPS proxy server with upstream forwarding
- [ ] Request/response interception and message array extraction
- [ ] Token counting (approximate using character-based heuristics)
- [ ] Basic heuristic pruning strategies
- [ ] Configuration loading and validation
- [ ] CLI interface for proxy control

### Phase 2: Advanced Pruning
- [ ] Per-strategy compression implementations
- [ ] Dynamic aggressiveness adjustment based on token budget
- [ ] Duplicate detection and deduplication
- [ ] Failed attempt removal logic
- [ ] Sub-agent output pattern recognition

### Phase 3: Session Janitor
- [ ] PostToolUse hook script
- [ ] JSONL parsing and rewriting
- [ ] Hook installation mechanism
- [ ] Persistent storage of pruning metadata

### Phase 4: LLM Integration
- [ ] Ollama client integration
- [ ] Intelligent summarization prompts
- [ ] Fallback and error handling
- [ ] Performance benchmarking

### Phase 5: Observability
- [ ] Token reduction metrics and reporting
- [ ] Pruning decision logging
- [ ] Session analysis tools
- [ ] Performance profiling

---

## Use Cases

**Long-Running Development Sessions**:
- Maintain context across hours-long debugging sessions
- Preserve critical historical decisions while pruning verbose outputs

**Large Codebase Analysis**:
- Read dozens of files without exhausting context window
- Keep essential architectural insights, discard redundant file content

**Iterative Experimentation**:
- Remove failed attempts automatically
- Keep successful execution paths clean and readable

**Multi-Agent Workflows**:
- Compress sub-agent outputs to key findings
- Prevent token explosion in hierarchical agent architectures

---

## Project Status

🔴 **Pre-Alpha** — Architecture defined, implementation pending.

**Current Stage**: Design and specification phase. Core algorithms are defined but not yet implemented.

**Next Milestone**: Phase 1 Core Proxy implementation.

---

## Contributing

Contributions are welcome once the core implementation is complete. Design feedback and architectural suggestions are appreciated.

**Areas for Future Enhancement**:
- Machine learning-based pruning strategies
- Integration with other LLM CLI tools
- Web UI for configuration and monitoring
- Cloud-based pruning service for team deployments

---

## License

MIT License

Copyright (c) 2026 SnipSnip contributors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

---

## Acknowledgments

Built for the Claude Code ecosystem. Inspired by the need for efficient context management in long-running AI-assisted development sessions.

**Related Projects**:
- [Claude Code](https://github.com/anthropics/claude-code) — Anthropic's official CLI
- [Ollama](https://github.com/ollama/ollama) — Local LLM runtime for optional intelligent compression
