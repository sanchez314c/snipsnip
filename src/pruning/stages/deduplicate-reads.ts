/**
 * Stage: Deduplicate File Reads
 *
 * When the same file is read multiple times during a conversation,
 * keep only the most recent read. The older reads consumed context
 * for content that was superseded by the latest version.
 */

import type { Message, ContentBlock } from '../../claude/message-types.js';
import type { PruningStage, PruningContext, PruningResult, PruningConfig } from '../types.js';
import { estimateBlockTokens } from '../token-estimator.js';

export class DeduplicateReads implements PruningStage {
  name = 'deduplicate-reads';
  order = 10;

  constructor(_config: PruningConfig) {}

  async process(context: PruningContext): Promise<PruningResult> {
    if (!context.config.stages.duplicateReads.enabled) {
      return { messages: context.messages, tokensSaved: 0, blocksModified: 0, blocksRemoved: 0, summary: 'Skipped (disabled)' };
    }

    // Use a clone so we never mutate the context's messages array in-place
    const messages = structuredClone(context.messages);

    // Track all Read tool uses by file path, recording their positions
    // Position = { messageIndex, blockIndex }
    const readsByPath = new Map<string, Array<{ msgIdx: number; blockIdx: number; toolUseId: string }>>();

    for (let mi = 0; mi < messages.length; mi++) {
      const msg = messages[mi];
      if (typeof msg.content === 'string') continue;

      for (let bi = 0; bi < msg.content.length; bi++) {
        const block = msg.content[bi];
        if (block.type === 'tool_use' && block.name === 'Read') {
          const filePath = (block.input as Record<string, unknown>).file_path as string;
          if (!filePath) continue;

          if (!readsByPath.has(filePath)) {
            readsByPath.set(filePath, []);
          }
          readsByPath.get(filePath)!.push({ msgIdx: mi, blockIdx: bi, toolUseId: block.id });
        }
      }
    }

    // Find tool_use IDs to remove (all but the last read of each file)
    const idsToRemove = new Set<string>();
    let tokensSaved = 0;
    let blocksRemoved = 0;

    for (const [_filePath, reads] of readsByPath) {
      if (reads.length <= 1) continue;

      // Keep the last read, remove all earlier ones
      const toRemove = reads.slice(0, -1);
      for (const r of toRemove) {
        idsToRemove.add(r.toolUseId);
      }
    }

    if (idsToRemove.size === 0) {
      return { messages, tokensSaved: 0, blocksModified: 0, blocksRemoved: 0, summary: 'No duplicate reads found' };
    }

    // Remove the tool_use blocks AND their corresponding tool_result blocks
    const prunedMessages: Message[] = [];

    for (const msg of messages) {
      if (typeof msg.content === 'string') {
        prunedMessages.push(msg);
        continue;
      }

      const filteredContent: ContentBlock[] = [];
      for (const block of msg.content) {
        // Remove tool_use blocks for duplicate reads
        if (block.type === 'tool_use' && idsToRemove.has(block.id)) {
          tokensSaved += estimateBlockTokens(block);
          blocksRemoved++;
          continue;
        }
        // Remove corresponding tool_result blocks
        if (block.type === 'tool_result' && idsToRemove.has(block.tool_use_id)) {
          tokensSaved += estimateBlockTokens(block);
          blocksRemoved++;
          continue;
        }
        filteredContent.push(block);
      }

      // Only include the message if it still has content
      if (filteredContent.length > 0) {
        prunedMessages.push({ ...msg, content: filteredContent });
      }
    }

    return {
      messages: prunedMessages,
      tokensSaved,
      blocksModified: 0,
      blocksRemoved,
      summary: `Removed ${idsToRemove.size} duplicate file reads (${blocksRemoved} blocks)`,
    };
  }
}
