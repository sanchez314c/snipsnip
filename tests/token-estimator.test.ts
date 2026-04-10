import { describe, it, expect } from 'vitest';
import {
  estimateStringTokens,
  estimateBlockTokens,
  estimateMessageTokens,
  estimateTokens,
} from '../src/pruning/token-estimator.js';
import type { Message, ContentBlock } from '../src/claude/message-types.js';

describe('estimateStringTokens', () => {
  it('returns 0 for empty string', () => {
    expect(estimateStringTokens('')).toBe(0);
  });

  it('returns 0 for undefined/null-ish input', () => {
    expect(estimateStringTokens(undefined as unknown as string)).toBe(0);
  });

  it('estimates short text', () => {
    const result = estimateStringTokens('hello world');
    expect(result).toBeGreaterThan(0);
    expect(result).toBeLessThan(20);
  });

  it('estimates longer prose text', () => {
    const prose = 'This is a longer piece of English text that should be classified as prose. '.repeat(10);
    const result = estimateStringTokens(prose);
    // With ~4.0 chars/token * 0.9 safety = ~3.6, 740 chars / 3.6 = ~205 tokens
    expect(result).toBeGreaterThan(100);
    expect(result).toBeLessThan(400);
  });

  it('estimates JSON content with higher token density', () => {
    const json = JSON.stringify({ key: 'value', nested: { arr: [1, 2, 3] } }).repeat(5);
    const result = estimateStringTokens(json);
    // JSON has lower chars/token (~2.8), so more tokens per character
    expect(result).toBeGreaterThan(0);
  });

  it('estimates code content', () => {
    const code = `
function hello(name: string): void {
  const greeting = \`Hello, \${name}!\`;
  console.log(greeting);
  if (name === 'world') {
    return;
  }
}
`.repeat(3);
    const result = estimateStringTokens(code);
    expect(result).toBeGreaterThan(0);
  });
});

describe('estimateBlockTokens', () => {
  it('handles text blocks', () => {
    const block: ContentBlock = { type: 'text', text: 'Hello world' };
    const tokens = estimateBlockTokens(block);
    expect(tokens).toBeGreaterThan(0);
  });

  it('handles tool_use blocks', () => {
    const block: ContentBlock = {
      type: 'tool_use',
      id: 'tu-001',
      name: 'Read',
      input: { file_path: '/home/user/project/src/index.ts' },
    };
    const tokens = estimateBlockTokens(block);
    expect(tokens).toBeGreaterThan(0);
  });

  it('handles tool_result blocks with string content', () => {
    const block: ContentBlock = {
      type: 'tool_result',
      tool_use_id: 'tu-001',
      content: 'File content here: import foo from "bar";',
    };
    const tokens = estimateBlockTokens(block);
    expect(tokens).toBeGreaterThan(0);
  });

  it('handles tool_result blocks with array content', () => {
    const block: ContentBlock = {
      type: 'tool_result',
      tool_use_id: 'tu-001',
      content: [{ type: 'text', text: 'some result' }],
    };
    const tokens = estimateBlockTokens(block);
    expect(tokens).toBeGreaterThan(0);
  });

  it('handles tool_result with empty content', () => {
    const block: ContentBlock = {
      type: 'tool_result',
      tool_use_id: 'tu-001',
      content: '',
    };
    const tokens = estimateBlockTokens(block);
    expect(tokens).toBe(0);
  });

  it('handles image blocks with fixed estimate', () => {
    const block: ContentBlock = {
      type: 'image',
      source: { type: 'base64', media_type: 'image/png', data: 'abc123' },
    };
    const tokens = estimateBlockTokens(block);
    expect(tokens).toBe(2000);
  });

  it('handles thinking blocks', () => {
    const block: ContentBlock = {
      type: 'thinking',
      thinking: 'Let me consider the approach for this problem...',
    };
    const tokens = estimateBlockTokens(block);
    expect(tokens).toBeGreaterThan(0);
  });
});

describe('estimateMessageTokens', () => {
  it('handles string content messages', () => {
    const msg: Message = { role: 'user', content: 'Hello there' };
    const tokens = estimateMessageTokens(msg);
    // 4 base tokens + string tokens
    expect(tokens).toBeGreaterThan(4);
  });

  it('handles array content messages', () => {
    const msg: Message = {
      role: 'assistant',
      content: [
        { type: 'text', text: 'Let me check that file.' },
        { type: 'tool_use', id: 'tu-001', name: 'Read', input: { file_path: '/test.ts' } },
      ],
    };
    const tokens = estimateMessageTokens(msg);
    expect(tokens).toBeGreaterThan(4);
  });

  it('includes base overhead of 4 tokens', () => {
    const msg: Message = { role: 'user', content: '' };
    const tokens = estimateMessageTokens(msg);
    expect(tokens).toBe(4); // base only, empty string = 0
  });
});

describe('estimateTokens', () => {
  it('returns 0 for empty array', () => {
    expect(estimateTokens([])).toBe(0);
  });

  it('sums tokens across messages', () => {
    const messages: Message[] = [
      { role: 'user', content: 'Hello' },
      { role: 'assistant', content: 'Hi there' },
    ];
    const tokens = estimateTokens(messages);
    expect(tokens).toBeGreaterThan(8); // at least 4+4 base
  });

  it('handles large message arrays', () => {
    const messages: Message[] = Array.from({ length: 50 }, (_, i) => ({
      role: (i % 2 === 0 ? 'user' : 'assistant') as 'user' | 'assistant',
      content: `Message number ${i} with some content to count.`,
    }));
    const tokens = estimateTokens(messages);
    expect(tokens).toBeGreaterThan(200);
  });
});
