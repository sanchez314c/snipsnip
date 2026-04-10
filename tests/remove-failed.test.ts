import { describe, it, expect } from 'vitest';
import { RemoveFailed } from '../src/pruning/stages/remove-failed.js';
import type { PruningContext } from '../src/pruning/types.js';
import type { Message } from '../src/claude/message-types.js';
import { DEFAULT_CONFIG } from '../src/config/defaults.js';

function makeContext(messages: Message[]): PruningContext {
  return {
    messages,
    originalMessages: structuredClone(messages),
    aggressiveness: 'moderate',
    tokenBudget: 180000,
    estimatedTokens: 50000,
    protectedTurns: 5,
    stats: {
      tokensBefore: 50000,
      tokensAfter: 0,
      stages: [],
      durationMs: 0,
      aggressiveness: 'moderate',
      budgetMet: false,
    },
    config: DEFAULT_CONFIG.pruning,
  };
}

describe('RemoveFailed', () => {
  const stage = new RemoveFailed(DEFAULT_CONFIG.pruning);

  it('removes failed tool attempt when successful retry exists with same fingerprint', async () => {
    const messages: Message[] = [
      {
        role: 'assistant',
        content: [
          { type: 'tool_use', id: 'tu-001', name: 'Bash', input: { command: 'npm test' } },
        ],
      },
      {
        role: 'user',
        content: [
          { type: 'tool_result', tool_use_id: 'tu-001', content: 'Error: Cannot find module', is_error: true },
        ],
      },
      {
        role: 'assistant',
        content: [
          { type: 'tool_use', id: 'tu-002', name: 'Bash', input: { command: 'npm test' } },
        ],
      },
      {
        role: 'user',
        content: [
          { type: 'tool_result', tool_use_id: 'tu-002', content: 'All tests passed' },
        ],
      },
    ];

    const result = await stage.process(makeContext(messages));
    expect(result.blocksRemoved).toBeGreaterThan(0);
    expect(result.tokensSaved).toBeGreaterThan(0);
  });

  it('keeps failed attempt when no successful retry exists', async () => {
    const messages: Message[] = [
      {
        role: 'assistant',
        content: [
          { type: 'tool_use', id: 'tu-001', name: 'Bash', input: { command: 'npm test' } },
        ],
      },
      {
        role: 'user',
        content: [
          { type: 'tool_result', tool_use_id: 'tu-001', content: 'Error: Cannot find module', is_error: true },
        ],
      },
    ];

    const result = await stage.process(makeContext(messages));
    expect(result.blocksRemoved).toBe(0);
  });

  it('does not remove failed attempt when retry has different fingerprint', async () => {
    const messages: Message[] = [
      {
        role: 'assistant',
        content: [
          { type: 'tool_use', id: 'tu-001', name: 'Bash', input: { command: 'npm test' } },
        ],
      },
      {
        role: 'user',
        content: [
          { type: 'tool_result', tool_use_id: 'tu-001', content: 'Error: test failed', is_error: true },
        ],
      },
      {
        role: 'assistant',
        content: [
          { type: 'tool_use', id: 'tu-002', name: 'Bash', input: { command: 'git status' } },
        ],
      },
      {
        role: 'user',
        content: [
          { type: 'tool_result', tool_use_id: 'tu-002', content: 'On branch main' },
        ],
      },
    ];

    const result = await stage.process(makeContext(messages));
    expect(result.blocksRemoved).toBe(0);
  });

  it('detects errors from content patterns when is_error is not set', async () => {
    const messages: Message[] = [
      {
        role: 'assistant',
        content: [
          { type: 'tool_use', id: 'tu-001', name: 'Read', input: { file_path: '/nonexistent.ts' } },
        ],
      },
      {
        role: 'user',
        content: [
          { type: 'tool_result', tool_use_id: 'tu-001', content: 'Error: ENOENT: no such file or directory' },
        ],
      },
      {
        role: 'assistant',
        content: [
          { type: 'tool_use', id: 'tu-002', name: 'Read', input: { file_path: '/nonexistent.ts' } },
        ],
      },
      {
        role: 'user',
        content: [
          { type: 'tool_result', tool_use_id: 'tu-002', content: 'file content here' },
        ],
      },
    ];

    const result = await stage.process(makeContext(messages));
    expect(result.blocksRemoved).toBeGreaterThan(0);
  });
});
