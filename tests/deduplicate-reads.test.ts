import { describe, it, expect } from 'vitest';
import { DeduplicateReads } from '../src/pruning/stages/deduplicate-reads.js';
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

describe('DeduplicateReads', () => {
  const stage = new DeduplicateReads(DEFAULT_CONFIG.pruning);

  it('removes duplicate reads of the same file, keeping latest', async () => {
    const messages: Message[] = [
      {
        role: 'assistant',
        content: [
          { type: 'tool_use', id: 'tu-001', name: 'Read', input: { file_path: '/src/index.ts' } },
        ],
      },
      {
        role: 'user',
        content: [
          { type: 'tool_result', tool_use_id: 'tu-001', content: 'first read content' },
        ],
      },
      {
        role: 'assistant',
        content: [
          { type: 'tool_use', id: 'tu-002', name: 'Read', input: { file_path: '/src/index.ts' } },
        ],
      },
      {
        role: 'user',
        content: [
          { type: 'tool_result', tool_use_id: 'tu-002', content: 'second read content (latest)' },
        ],
      },
    ];

    const result = await stage.process(makeContext(messages));
    expect(result.blocksRemoved).toBe(2); // tool_use + tool_result for first read

    // Verify the latest read is preserved
    const remainingResults = result.messages.flatMap(m =>
      typeof m.content === 'string' ? [] : m.content.filter(b => b.type === 'tool_result')
    );
    expect(remainingResults).toHaveLength(1);
    expect((remainingResults[0] as { content: string }).content).toBe('second read content (latest)');
  });

  it('does nothing when no duplicates exist', async () => {
    const messages: Message[] = [
      {
        role: 'assistant',
        content: [
          { type: 'tool_use', id: 'tu-001', name: 'Read', input: { file_path: '/src/a.ts' } },
        ],
      },
      {
        role: 'user',
        content: [
          { type: 'tool_result', tool_use_id: 'tu-001', content: 'file a' },
        ],
      },
      {
        role: 'assistant',
        content: [
          { type: 'tool_use', id: 'tu-002', name: 'Read', input: { file_path: '/src/b.ts' } },
        ],
      },
      {
        role: 'user',
        content: [
          { type: 'tool_result', tool_use_id: 'tu-002', content: 'file b' },
        ],
      },
    ];

    const result = await stage.process(makeContext(messages));
    expect(result.blocksRemoved).toBe(0);
    expect(result.tokensSaved).toBe(0);
  });

  it('handles string content messages without error', async () => {
    const messages: Message[] = [
      { role: 'user', content: 'Hello' },
      { role: 'assistant', content: 'Hi' },
    ];

    const result = await stage.process(makeContext(messages));
    expect(result.blocksRemoved).toBe(0);
    expect(result.messages).toHaveLength(2);
  });

  it('respects disabled config', async () => {
    const disabledConfig = structuredClone(DEFAULT_CONFIG.pruning);
    disabledConfig.stages.duplicateReads.enabled = false;
    const disabledStage = new DeduplicateReads(disabledConfig);

    const messages: Message[] = [
      {
        role: 'assistant',
        content: [{ type: 'tool_use', id: 'tu-001', name: 'Read', input: { file_path: '/src/a.ts' } }],
      },
      {
        role: 'user',
        content: [{ type: 'tool_result', tool_use_id: 'tu-001', content: 'content' }],
      },
      {
        role: 'assistant',
        content: [{ type: 'tool_use', id: 'tu-002', name: 'Read', input: { file_path: '/src/a.ts' } }],
      },
      {
        role: 'user',
        content: [{ type: 'tool_result', tool_use_id: 'tu-002', content: 'content again' }],
      },
    ];

    const ctx = makeContext(messages);
    ctx.config = disabledConfig;
    const result = await disabledStage.process(ctx);
    expect(result.summary).toBe('Skipped (disabled)');
  });
});
