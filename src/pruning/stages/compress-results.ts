/**
 * Stage: Compress Search Results
 *
 * Grep and Glob results often return large amounts of data.
 * This stage compresses them to essential information:
 * file paths and minimal context.
 */

import type { ToolResultBlock } from '../../claude/message-types.js';
import type { PruningStage, PruningContext, PruningResult, PruningConfig } from '../types.js';
import { estimateStringTokens } from '../token-estimator.js';

/** Max file paths to keep in compressed glob output */
const MAX_GLOB_PATHS = 20;

export class CompressResults implements PruningStage {
  name = 'compress-search-results';
  order = 30;

  constructor(_config: PruningConfig) {}

  private compressGrepResult(content: string, keepSnippetLines: number): string {
    const lines = content.split('\n');
    if (lines.length <= 10) return content;

    // Extract unique file paths from grep output (path:line:content format)
    const files = new Set<string>();
    const snippets: string[] = [];

    for (const line of lines) {
      const match = line.match(/^([^:]+):\d+:/);
      if (match) {
        files.add(match[1]);
        if (keepSnippetLines > 0 && snippets.length < keepSnippetLines * files.size) {
          snippets.push(line);
        }
      } else if (line.trim()) {
        snippets.push(line);
      }
    }

    const result = [`[snipsnip: Compressed from ${lines.length} lines]`];
    result.push(`Files (${files.size}): ${[...files].join(', ')}`);
    if (snippets.length > 0) {
      result.push('', ...snippets);
    }
    return result.join('\n');
  }

  private compressGlobResult(content: string): string {
    const lines = content.split('\n').filter(l => l.trim());
    if (lines.length <= MAX_GLOB_PATHS) return content;

    // Group by directory for compression
    const dirGroups = new Map<string, string[]>();
    for (const line of lines) {
      const lastSlash = line.lastIndexOf('/');
      const dir = lastSlash > 0 ? line.slice(0, lastSlash) : '.';
      const file = lastSlash > 0 ? line.slice(lastSlash + 1) : line;
      if (!dirGroups.has(dir)) dirGroups.set(dir, []);
      dirGroups.get(dir)!.push(file);
    }

    const result = [`[snipsnip: Compressed ${lines.length} file matches to top ${MAX_GLOB_PATHS}]`];

    // Keep first MAX_GLOB_PATHS paths
    let count = 0;
    for (const line of lines) {
      if (count >= MAX_GLOB_PATHS) break;
      result.push(line);
      count++;
    }

    const remaining = lines.length - MAX_GLOB_PATHS;
    if (remaining > 0) {
      result.push(`... and ${remaining} more files across ${dirGroups.size} directories`);
    }

    return result.join('\n');
  }

  async process(context: PruningContext): Promise<PruningResult> {
    if (!context.config.stages.searchResults.enabled) {
      return { messages: context.messages, tokensSaved: 0, blocksModified: 0, blocksRemoved: 0, summary: 'Skipped (disabled)' };
    }

    const keepSnippetLines = context.config.stages.searchResults.keepSnippetLines;
    let tokensSaved = 0;
    let blocksModified = 0;

    // Find tool_use IDs for Grep/Glob calls
    const searchToolIds = new Map<string, string>();
    const messages = structuredClone(context.messages);

    for (const msg of messages) {
      if (typeof msg.content === 'string') continue;
      for (const block of msg.content) {
        if (block.type === 'tool_use' && (block.name === 'Grep' || block.name === 'Glob')) {
          searchToolIds.set(block.id, block.name);
        }
      }
    }

    // Compress corresponding tool_result blocks
    for (const msg of messages) {
      if (typeof msg.content === 'string') continue;

      for (let i = 0; i < msg.content.length; i++) {
        const block = msg.content[i];
        if (block.type !== 'tool_result') continue;

        const toolName = searchToolIds.get(block.tool_use_id);
        if (!toolName) continue;

        const content = typeof block.content === 'string' ? block.content : '';
        if (!content || content.length < 200) continue;

        const tokensBefore = estimateStringTokens(content);
        let compressed: string;

        if (toolName === 'Grep') {
          compressed = this.compressGrepResult(content, keepSnippetLines);
        } else {
          compressed = this.compressGlobResult(content);
        }

        const tokensAfter = estimateStringTokens(compressed);
        if (tokensAfter < tokensBefore) {
          (msg.content[i] as ToolResultBlock).content = compressed;
          tokensSaved += tokensBefore - tokensAfter;
          blocksModified++;
        }
      }
    }

    return {
      messages,
      tokensSaved,
      blocksModified,
      blocksRemoved: 0,
      summary: tokensSaved > 0
        ? `Compressed ${blocksModified} search results (~${tokensSaved} tokens saved)`
        : 'No search results needed compression',
    };
  }
}
