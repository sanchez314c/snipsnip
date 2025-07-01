/**
 * Stage: Collapse Sub-Agent Outputs
 *
 * Task tool results (sub-agent outputs) can be enormous — often 5-80KB
 * of exploration steps, intermediate searches, and verbose analysis.
 * This stage truncates them to a configurable maximum length.
 */

import type { ToolResultBlock } from '../../claude/message-types.js';
import type { PruningStage, PruningContext, PruningResult, PruningConfig } from '../types.js';
import { estimateStringTokens } from '../token-estimator.js';

export class CollapseSubagents implements PruningStage {
  name = 'collapse-subagents';
  order = 60;

  constructor(_config: PruningConfig) {}

  private collapseOutput(content: string, maxLength: number): string {
    if (content.length <= maxLength) return content;

    // Try to find a natural break point near maxLength
    const cutPoint = content.lastIndexOf('\n', maxLength);
    const effectiveCut = cutPoint > maxLength * 0.5 ? cutPoint : maxLength;

    const truncated = content.slice(0, effectiveCut);
    const omittedChars = content.length - effectiveCut;

    return `${truncated}\n\n[snipsnip: Sub-agent output truncated, ${omittedChars} chars omitted]`;
  }

  async process(context: PruningContext): Promise<PruningResult> {
    if (!context.config.stages.subAgentOutputs.enabled) {
      return { messages: context.messages, tokensSaved: 0, blocksModified: 0, blocksRemoved: 0, summary: 'Skipped (disabled)' };
    }

    const maxLength = context.config.stages.subAgentOutputs.maxOutputLength;
    let tokensSaved = 0;
    let blocksModified = 0;

    // Find Task tool_use IDs
    const taskIds = new Set<string>();
    const messages = structuredClone(context.messages);

    for (const msg of messages) {
      if (typeof msg.content === 'string') continue;
      for (const block of msg.content) {
        if (block.type === 'tool_use' && block.name === 'Task') {
          taskIds.add(block.id);
        }
      }
    }

    // Collapse Task tool_result blocks
    for (const msg of messages) {
      if (typeof msg.content === 'string') continue;

      for (let i = 0; i < msg.content.length; i++) {
        const block = msg.content[i];
        if (block.type !== 'tool_result') continue;
        if (!taskIds.has(block.tool_use_id)) continue;

        const content = typeof block.content === 'string' ? block.content : '';
        if (!content || content.length <= maxLength) continue;

        const tokensBefore = estimateStringTokens(content);
        const collapsed = this.collapseOutput(content, maxLength);
        const tokensAfter = estimateStringTokens(collapsed);

        if (tokensAfter < tokensBefore) {
          (msg.content[i] as ToolResultBlock).content = collapsed;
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
        ? `Collapsed ${blocksModified} sub-agent outputs (~${tokensSaved} tokens saved)`
        : 'No sub-agent outputs needed collapsing',
    };
  }
}
