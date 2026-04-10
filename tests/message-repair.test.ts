import { describe, it, expect } from 'vitest';
import { MessageRepair } from '../src/pruning/stages/message-repair.js';
import type { PruningContext } from '../src/pruning/types.js';
import type { Message, ContentBlock } from '../src/claude/message-types.js';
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

describe('MessageRepair', () => {
  const stage = new MessageRepair(DEFAULT_CONFIG.pruning);

  it('removes orphaned tool_result blocks (no matching tool_use)', async () => {
    const messages: Message[] = [
      { role: 'user', content: 'Hello' },
      { role: 'assistant', content: [{ type: 'text', text: 'Hi' }] },
      {
        role: 'user',
        content: [
          { type: 'tool_result', tool_use_id: 'tu-nonexistent', content: 'orphaned result' },
        ],
      },
    ];

    const result = await stage.process(makeContext(messages));
    // The orphaned tool_result should be removed/replaced with placeholder
    const userMessages = result.messages.filter(m => m.role === 'user');
    for (const msg of userMessages) {
      if (typeof msg.content !== 'string') {
        const orphans = msg.content.filter(
          (b: ContentBlock) => b.type === 'tool_result' && (b as { tool_use_id: string }).tool_use_id === 'tu-nonexistent'
        );
        expect(orphans).toHaveLength(0);
      }
    }
  });

  it('removes orphaned tool_use blocks (no matching tool_result)', async () => {
    const messages: Message[] = [
      { role: 'user', content: 'Do something' },
      {
        role: 'assistant',
        content: [
          { type: 'tool_use', id: 'tu-orphan', name: 'Read', input: { file_path: '/test.ts' } },
        ],
      },
      {
        role: 'user',
        content: [{ type: 'text', text: 'I changed my mind' }],
      },
    ];

    const result = await stage.process(makeContext(messages));
    const assistantMessages = result.messages.filter(m => m.role === 'assistant');
    for (const msg of assistantMessages) {
      if (typeof msg.content !== 'string') {
        const orphans = msg.content.filter(
          (b: ContentBlock) => b.type === 'tool_use' && (b as { id: string }).id === 'tu-orphan'
        );
        expect(orphans).toHaveLength(0);
      }
    }
  });

  it('fixes adjacent same-role messages by merging', async () => {
    const messages: Message[] = [
      { role: 'user', content: 'First message' },
      { role: 'user', content: 'Second message (same role)' },
      { role: 'assistant', content: 'Response' },
    ];

    const result = await stage.process(makeContext(messages));
    // Adjacent user messages should be merged
    let lastRole = '';
    for (const msg of result.messages) {
      if (lastRole) {
        expect(msg.role).not.toBe(lastRole);
      }
      lastRole = msg.role;
    }
  });

  it('injects placeholder for empty content arrays', async () => {
    const messages: Message[] = [
      { role: 'user', content: 'Hello' },
      { role: 'assistant', content: [] as ContentBlock[] },
      { role: 'user', content: 'Still there?' },
    ];

    const result = await stage.process(makeContext(messages));
    for (const msg of result.messages) {
      if (typeof msg.content !== 'string') {
        expect(msg.content.length).toBeGreaterThan(0);
      }
    }
  });

  it('passes through well-formed messages unchanged', async () => {
    const messages: Message[] = [
      { role: 'user', content: 'Hello' },
      {
        role: 'assistant',
        content: [
          { type: 'text', text: 'Let me check.' },
          { type: 'tool_use', id: 'tu-001', name: 'Read', input: { file_path: '/test.ts' } },
        ],
      },
      {
        role: 'user',
        content: [
          { type: 'tool_result', tool_use_id: 'tu-001', content: 'file content' },
        ],
      },
      { role: 'assistant', content: 'Done' },
    ];

    const result = await stage.process(makeContext(messages));
    expect(result.messages).toHaveLength(4);
  });
});
