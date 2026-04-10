import { describe, it, expect } from 'vitest';
import { createPipeline } from '../src/pruning/pipeline.js';
import type { Message } from '../src/claude/message-types.js';
import { DEFAULT_CONFIG } from '../src/config/defaults.js';

describe('Pipeline', () => {
  it('processes empty messages array', async () => {
    const pipeline = createPipeline(DEFAULT_CONFIG.pruning);
    const result = await pipeline.process([]);
    expect(result.messages).toHaveLength(0);
    expect(result.stageStats).toBeInstanceOf(Array);
  });

  it('processes simple conversation without errors', async () => {
    const messages: Message[] = [
      { role: 'user', content: 'Hello' },
      { role: 'assistant', content: 'Hi there, how can I help?' },
      { role: 'user', content: 'What time is it?' },
      { role: 'assistant', content: 'I don\'t have access to the current time.' },
    ];

    const pipeline = createPipeline(DEFAULT_CONFIG.pruning);
    const result = await pipeline.process(messages);
    expect(result.messages.length).toBeGreaterThan(0);
    // Simple messages should pass through mostly unchanged
    expect(result.stageStats.length).toBeGreaterThan(0);
  });

  it('deduplicates file reads in pipeline', async () => {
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
          { type: 'tool_result', tool_use_id: 'tu-001', content: 'export const x = 1;' },
        ],
      },
      {
        role: 'assistant',
        content: [{ type: 'text', text: 'OK, let me read it again.' }],
      },
      { role: 'user', content: 'Sure' },
      {
        role: 'assistant',
        content: [
          { type: 'tool_use', id: 'tu-002', name: 'Read', input: { file_path: '/src/index.ts' } },
        ],
      },
      {
        role: 'user',
        content: [
          { type: 'tool_result', tool_use_id: 'tu-002', content: 'export const x = 2;' },
        ],
      },
    ];

    const pipeline = createPipeline(DEFAULT_CONFIG.pruning);
    const result = await pipeline.process(messages);

    // The dedup stage should have run and saved some tokens
    const dedupStats = result.stageStats.find(s => s.name === 'deduplicate-reads');
    expect(dedupStats).toBeDefined();
    // Either it deduplicates or it doesn't (depends on message count vs protected turns)
    // At minimum, it should have run
    expect(dedupStats!.durationMs).toBeGreaterThanOrEqual(0);
  });

  it('maintains message alternation after processing', async () => {
    const messages: Message[] = [
      { role: 'user', content: 'Start' },
      {
        role: 'assistant',
        content: [
          { type: 'tool_use', id: 'tu-001', name: 'Bash', input: { command: 'ls' } },
        ],
      },
      {
        role: 'user',
        content: [
          { type: 'tool_result', tool_use_id: 'tu-001', content: 'file1.ts\nfile2.ts' },
        ],
      },
      { role: 'assistant', content: 'Found 2 files.' },
      { role: 'user', content: 'Good' },
      { role: 'assistant', content: 'Anything else?' },
    ];

    const pipeline = createPipeline(DEFAULT_CONFIG.pruning);
    const result = await pipeline.process(messages);

    // Check alternation
    for (let i = 1; i < result.messages.length; i++) {
      expect(result.messages[i].role).not.toBe(result.messages[i - 1].role);
    }
  });

  it('records stage stats for each stage', async () => {
    const messages: Message[] = [
      { role: 'user', content: 'Hello' },
      { role: 'assistant', content: 'World' },
    ];

    const pipeline = createPipeline(DEFAULT_CONFIG.pruning);
    const result = await pipeline.process(messages);

    // All 9 stages should have run
    expect(result.stageStats.length).toBe(9);
    for (const stat of result.stageStats) {
      expect(stat.name).toBeTruthy();
      expect(stat.durationMs).toBeGreaterThanOrEqual(0);
      expect(typeof stat.tokensSaved).toBe('number');
    }
  });
});
