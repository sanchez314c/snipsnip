/**
 * Stage: Remove Failed Attempts
 *
 * When a tool call fails and is subsequently retried successfully
 * with SIMILAR input, the failed attempt consumes context without value.
 * This stage identifies and removes them.
 *
 * Key improvement over v1: Compares tool input fingerprints, not just
 * tool names. A failed Bash("npm test") won't match a successful
 * Bash("git status") — they must be the same operation.
 */

import type { Message, ContentBlock, ToolResultBlock } from '../../claude/message-types.js';
import type { PruningStage, PruningContext, PruningResult, PruningConfig } from '../types.js';
import { estimateBlockTokens } from '../token-estimator.js';

export class RemoveFailed implements PruningStage {
  name = 'remove-failed';
  order = 20;

  constructor(_config: PruningConfig) {}

  /**
   * Generate a fingerprint for a tool call based on name + key input params.
   * Two tool calls with the same fingerprint represent "the same operation."
   */
  private getToolFingerprint(name: string, input: Record<string, unknown>): string {
    switch (name) {
      case 'Read':
        return `Read:${input.file_path ?? ''}`;
      case 'Write':
        return `Write:${input.file_path ?? ''}`;
      case 'Edit':
        return `Edit:${input.file_path ?? ''}:${String(input.old_string ?? '').slice(0, 50)}`;
      case 'Bash':
        // Normalize the command: trim, lowercase for comparison
        return `Bash:${String(input.command ?? '').trim().slice(0, 100)}`;
      case 'Grep':
        return `Grep:${input.pattern ?? ''}:${input.path ?? ''}`;
      case 'Glob':
        return `Glob:${input.pattern ?? ''}:${input.path ?? ''}`;
      case 'Task':
        return `Task:${String(input.description ?? '').slice(0, 80)}`;
      default:
        return `${name}:${JSON.stringify(input).slice(0, 100)}`;
    }
  }

  private isErrorResult(block: ContentBlock): boolean {
    if (block.type !== 'tool_result') return false;
    const result = block as ToolResultBlock;
    if (result.is_error) return true;

    const content = typeof result.content === 'string' ? result.content : '';
    // Only match clear error indicators, avoid false positives
    const errorPatterns = [
      /^Error:/m,
      /ENOENT/,
      /EACCES/,
      /permission denied/i,
      /no such file or directory/i,
      /command not found/,
      /exit code: [1-9]\d*/,
      /Cannot find module/,
      /SyntaxError:/,
      /TypeError:/,
      /ReferenceError:/,
    ];
    return errorPatterns.some(p => p.test(content));
  }

  async process(context: PruningContext): Promise<PruningResult> {
    if (!context.config.stages.failedTools.enabled) {
      return { messages: context.messages, tokensSaved: 0, blocksModified: 0, blocksRemoved: 0, summary: 'Skipped (disabled)' };
    }

    // Work on a clone so we don't mutate context.messages in-place
    const messages = structuredClone(context.messages);
    const graceWindow = context.config.stages.failedTools.graceWindow;

    interface ToolUseInfo {
      msgIdx: number;
      blockIdx: number;
      name: string;
      input: Record<string, unknown>;
      fingerprint: string;
      toolUseId: string;
      isError: boolean;
    }

    const toolUses: ToolUseInfo[] = [];

    // First pass: collect all tool uses
    for (let mi = 0; mi < messages.length; mi++) {
      const msg = messages[mi];
      if (typeof msg.content === 'string') continue;

      for (let bi = 0; bi < msg.content.length; bi++) {
        const block = msg.content[bi];
        if (block.type === 'tool_use') {
          const input = block.input as Record<string, unknown>;
          toolUses.push({
            msgIdx: mi,
            blockIdx: bi,
            name: block.name,
            input,
            fingerprint: this.getToolFingerprint(block.name, input),
            toolUseId: block.id,
            isError: false,
          });
        }
      }
    }

    // Second pass: match results to tool uses and check for errors
    for (let mi = 0; mi < messages.length; mi++) {
      const msg = messages[mi];
      if (typeof msg.content === 'string') continue;

      for (let bi = 0; bi < msg.content.length; bi++) {
        const block = msg.content[bi];
        if (block.type === 'tool_result') {
          const tu = toolUses.find(t => t.toolUseId === block.tool_use_id);
          if (tu) {
            tu.isError = this.isErrorResult(block);
          }
        }
      }
    }

    // Find failed tool uses with a subsequent successful retry of SAME operation
    const idsToRemove = new Set<string>();

    for (let i = 0; i < toolUses.length; i++) {
      const tu = toolUses[i];
      if (!tu.isError) continue;

      // Look for successful retry with MATCHING FINGERPRINT within grace window
      for (let j = i + 1; j < Math.min(i + graceWindow + 1, toolUses.length); j++) {
        const candidate = toolUses[j];
        if (candidate.fingerprint === tu.fingerprint && !candidate.isError) {
          idsToRemove.add(tu.toolUseId);
          break;
        }
      }
    }

    if (idsToRemove.size === 0) {
      return { messages, tokensSaved: 0, blocksModified: 0, blocksRemoved: 0, summary: 'No removable failed attempts' };
    }

    // Remove failed tool_use and tool_result blocks
    let tokensSaved = 0;
    let blocksRemoved = 0;
    const prunedMessages: Message[] = [];

    for (const msg of messages) {
      if (typeof msg.content === 'string') {
        prunedMessages.push(msg);
        continue;
      }

      const filteredContent: ContentBlock[] = [];
      for (const block of msg.content) {
        if (block.type === 'tool_use' && idsToRemove.has(block.id)) {
          tokensSaved += estimateBlockTokens(block);
          blocksRemoved++;
          continue;
        }
        if (block.type === 'tool_result' && idsToRemove.has(block.tool_use_id)) {
          tokensSaved += estimateBlockTokens(block);
          blocksRemoved++;
          continue;
        }
        filteredContent.push(block);
      }

      // Keep messages even if content is empty — message-repair will handle
      prunedMessages.push({ ...msg, content: filteredContent.length > 0 ? filteredContent : [{ type: 'text', text: '[context pruned]' }] });
    }

    return {
      messages: prunedMessages,
      tokensSaved,
      blocksModified: 0,
      blocksRemoved,
      summary: `Removed ${idsToRemove.size} failed tool attempts (${blocksRemoved} blocks)`,
    };
  }
}
