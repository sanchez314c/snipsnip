/**
 * Stage: Truncate Bash Output
 *
 * Bash tool results frequently contain verbose build logs, test output,
 * and installation progress that consumed massive context. This stage
 * truncates to exit status + last N lines + any error/warning lines.
 */

import type { ToolResultBlock } from '../../claude/message-types.js';
import type { PruningStage, PruningContext, PruningResult, PruningConfig } from '../types.js';
import { estimateStringTokens } from '../token-estimator.js';

export class TruncateBash implements PruningStage {
  name = 'truncate-bash';
  order = 40;

  constructor(_config: PruningConfig) {}

  private truncateOutput(content: string, keepLastLines: number, keepErrorLines: boolean): string {
    const lines = content.split('\n');
    if (lines.length <= keepLastLines + 5) return content; // Small enough

    const result: string[] = [`[snipsnip: Truncated from ${lines.length} lines]`];

    // Extract error/warning lines if enabled
    if (keepErrorLines) {
      const errorLines = lines.filter(l =>
        /error|ERR!|FAIL|fatal|panic|exception|traceback/i.test(l) &&
        !/\d+ errors?/i.test(l) // Skip summary lines like "0 errors"
      );
      if (errorLines.length > 0) {
        result.push('', '--- Errors/Warnings ---');
        // Deduplicate and limit
        const unique = [...new Set(errorLines)].slice(0, 20);
        result.push(...unique);
      }
    }

    // Keep last N lines
    result.push('', '--- Last output ---');
    result.push(...lines.slice(-keepLastLines));

    return result.join('\n');
  }

  async process(context: PruningContext): Promise<PruningResult> {
    if (!context.config.stages.bashOutput.enabled) {
      return { messages: context.messages, tokensSaved: 0, blocksModified: 0, blocksRemoved: 0, summary: 'Skipped (disabled)' };
    }

    const keepLastLines = context.config.stages.bashOutput.keepLastLines;
    const keepErrorLines = context.config.stages.bashOutput.keepErrorLines;
    let tokensSaved = 0;
    let blocksModified = 0;

    // Find Bash tool_use IDs
    const bashIds = new Set<string>();
    const messages = structuredClone(context.messages);

    for (const msg of messages) {
      if (typeof msg.content === 'string') continue;
      for (const block of msg.content) {
        if (block.type === 'tool_use' && block.name === 'Bash') {
          bashIds.add(block.id);
        }
      }
    }

    // Truncate Bash tool_result blocks
    for (const msg of messages) {
      if (typeof msg.content === 'string') continue;

      for (let i = 0; i < msg.content.length; i++) {
        const block = msg.content[i];
        if (block.type !== 'tool_result') continue;
        if (!bashIds.has(block.tool_use_id)) continue;

        const content = typeof block.content === 'string' ? block.content : '';
        if (!content || content.split('\n').length <= keepLastLines + 5) continue;

        const tokensBefore = estimateStringTokens(content);
        const truncated = this.truncateOutput(content, keepLastLines, keepErrorLines);
        const tokensAfter = estimateStringTokens(truncated);

        if (tokensAfter < tokensBefore) {
          (msg.content[i] as ToolResultBlock).content = truncated;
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
        ? `Truncated ${blocksModified} bash outputs (~${tokensSaved} tokens saved)`
        : 'No bash outputs needed truncation',
    };
  }
}
