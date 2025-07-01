/**
 * Token Estimator
 *
 * Estimates token counts for messages arrays without access to
 * Claude's actual tokenizer. Uses content-type-aware heuristics
 * with a 10% safety margin to avoid underestimation.
 *
 * Ratios (chars per token, measured against Claude's tokenizer):
 * - English prose: ~4.0
 * - Source code: ~3.2
 * - JSON/structured: ~2.8
 * - File paths: ~3.0
 * - Mixed/default: ~3.5
 *
 * We apply a 0.9x multiplier (10% safety margin) so we slightly
 * overestimate token counts. Better to prune slightly more than
 * to hit API limits.
 */

import type { Message, ContentBlock } from '../claude/message-types.js';

const SAFETY_MARGIN = 0.9; // 10% overestimate

/** Detect content type and return appropriate chars-per-token ratio */
function detectRatio(text: string): number {
  if (!text || text.length < 20) return 3.5;

  // Sample the first 500 chars for classification
  const sample = text.slice(0, 500);

  // JSON detection: high density of {, }, [, ], :, "
  const jsonChars = (sample.match(/[{}\[\]:,"]/g) ?? []).length;
  if (jsonChars / sample.length > 0.15) return 2.8;

  // Code detection: indentation, semicolons, brackets, arrows
  const codeIndicators = (sample.match(/[;(){}=><]|^\s{2,}/gm) ?? []).length;
  if (codeIndicators / sample.length > 0.05) return 3.2;

  // File path detection: slash-heavy content
  const slashes = (sample.match(/\//g) ?? []).length;
  if (slashes / sample.length > 0.08) return 3.0;

  // Default: English prose
  return 4.0;
}

/** Estimate token count for a string with content-type awareness */
export function estimateStringTokens(text: string): number {
  if (!text) return 0;
  const ratio = detectRatio(text) * SAFETY_MARGIN;
  return Math.ceil(text.length / ratio);
}

/** Estimate token count for a single content block */
export function estimateBlockTokens(block: ContentBlock): number {
  switch (block.type) {
    case 'text':
      return estimateStringTokens(block.text);
    case 'tool_use': {
      // Tool name is short, input is typically JSON
      const inputStr = JSON.stringify(block.input);
      return (
        Math.ceil(block.name.length / 3.5) +
        Math.ceil(inputStr.length / (2.8 * SAFETY_MARGIN))
      );
    }
    case 'tool_result': {
      if (typeof block.content === 'string') {
        return estimateStringTokens(block.content);
      }
      if (Array.isArray(block.content)) {
        return block.content.reduce((sum, b) => sum + estimateBlockTokens(b), 0);
      }
      return 0;
    }
    case 'image':
      // Images vary by resolution. Use conservative estimate.
      // Small: ~300, Medium: ~1000, Large: ~3000, Screenshot: ~5000
      // We use 2000 as a reasonable middle ground
      return 2000;
    case 'thinking':
      return estimateStringTokens(block.thinking);
    default:
      return 0;
  }
}

/** Estimate token count for a single message */
export function estimateMessageTokens(message: Message): number {
  // Role tokens (user/assistant) + structural overhead
  let tokens = 4;

  if (typeof message.content === 'string') {
    tokens += estimateStringTokens(message.content);
  } else if (Array.isArray(message.content)) {
    for (const block of message.content) {
      tokens += estimateBlockTokens(block);
    }
  }

  return tokens;
}

/** Estimate token count for an array of messages */
export function estimateTokens(messages: Message[]): number {
  return messages.reduce((sum, msg) => sum + estimateMessageTokens(msg), 0);
}
