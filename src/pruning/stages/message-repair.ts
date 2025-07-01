/**
 * Stage: Message Repair (POST-PRUNING CONSISTENCY)
 *
 * This is the most critical stage in the pipeline. After all pruning
 * stages have run, the messages array may violate Anthropic API invariants:
 *
 * 1. Messages must alternate: user → assistant → user → assistant
 * 2. Every tool_use in an assistant message must have a tool_result
 *    in the immediately following user message
 * 3. Every tool_result must reference a tool_use from the preceding
 *    assistant message
 * 4. No message may have an empty content array
 *
 * This stage scans for and repairs all violations.
 */

import type { Message, ContentBlock } from '../../claude/message-types.js';
import type { PruningStage, PruningContext, PruningResult, PruningConfig } from '../types.js';
import { estimateTokens } from '../token-estimator.js';

export class MessageRepair implements PruningStage {
  name = 'message-repair';
  order = 95;

  constructor(_config: PruningConfig) {}

  async process(context: PruningContext): Promise<PruningResult> {
    const tokensBefore = estimateTokens(context.messages);
    let messages = structuredClone(context.messages);

    // --- Pass 1: Remove orphaned tool_result blocks ---
    // A tool_result is orphaned if there's no tool_use with matching ID
    // in the immediately preceding assistant message
    const allToolUseIds = new Set<string>();
    for (const msg of messages) {
      if (typeof msg.content === 'string') continue;
      for (const block of msg.content) {
        if (block.type === 'tool_use') {
          allToolUseIds.add(block.id);
        }
      }
    }

    for (const msg of messages) {
      if (typeof msg.content === 'string' || msg.role !== 'user') continue;
      msg.content = msg.content.filter(block => {
        if (block.type === 'tool_result') {
          return allToolUseIds.has(block.tool_use_id);
        }
        return true;
      });
    }

    // --- Pass 2: Remove orphaned tool_use blocks ---
    // A tool_use is orphaned if there's no tool_result with matching ID
    // in the immediately following user message
    const allToolResultIds = new Set<string>();
    for (const msg of messages) {
      if (typeof msg.content === 'string') continue;
      for (const block of msg.content) {
        if (block.type === 'tool_result') {
          allToolResultIds.add(block.tool_use_id);
        }
      }
    }

    for (const msg of messages) {
      if (typeof msg.content === 'string' || msg.role !== 'assistant') continue;
      msg.content = msg.content.filter(block => {
        if (block.type === 'tool_use') {
          return allToolResultIds.has(block.id);
        }
        return true;
      });
    }

    // --- Pass 3: Handle empty messages ---
    // If a message's content array is empty after orphan removal,
    // inject placeholder text instead of dropping it (to preserve alternation)
    for (const msg of messages) {
      if (typeof msg.content === 'string') continue;
      if (msg.content.length === 0) {
        msg.content = [{ type: 'text', text: '[context pruned]' }];
      }
    }

    // --- Pass 4: Fix alternation ---
    // Merge adjacent same-role messages and ensure strict alternation
    messages = this.fixAlternation(messages);

    // --- Pass 5: Strict tool pairing validation ---
    // Walk pairs of (assistant, user) messages and ensure every tool_use
    // in the assistant has exactly one tool_result in the next user message
    messages = this.validateToolPairing(messages);

    const tokensAfter = estimateTokens(messages);
    const tokensSaved = tokensBefore - tokensAfter;

    return {
      messages,
      tokensSaved: Math.max(0, tokensSaved),
      blocksModified: 0,
      blocksRemoved: tokensSaved > 0 ? 1 : 0, // approximate
      summary: tokensSaved > 0
        ? `Repaired message consistency (~${tokensSaved} tokens adjusted)`
        : 'Messages already consistent',
    };
  }

  /**
   * Merge adjacent same-role messages to fix alternation.
   */
  private fixAlternation(messages: Message[]): Message[] {
    if (messages.length === 0) return messages;

    const result: Message[] = [messages[0]];

    for (let i = 1; i < messages.length; i++) {
      const prev = result[result.length - 1];
      const curr = messages[i];

      if (prev.role === curr.role) {
        // Same role adjacent — merge content arrays
        const prevContent = this.normalizeContent(prev);
        const currContent = this.normalizeContent(curr);
        prev.content = [...prevContent, ...currContent];
      } else {
        result.push(curr);
      }
    }

    // Ensure first message is from user
    if (result.length > 0 && result[0].role !== 'user') {
      result.unshift({ role: 'user', content: [{ type: 'text', text: '[session start]' }] });
    }

    // Ensure last message before sending is from user (API expects user last)
    // Actually, Claude Code sends user message as the last — the assistant response
    // comes back from the API. So the messages array should end with a user message.
    // However, we should not enforce this — Claude Code handles it.

    return result;
  }

  /**
   * Validate that every tool_use in assistant messages has a matching
   * tool_result in the next user message, and vice versa.
   * Remove unmatched blocks.
   */
  private validateToolPairing(messages: Message[]): Message[] {
    for (let i = 0; i < messages.length - 1; i++) {
      const assistant = messages[i];
      const user = messages[i + 1];

      if (assistant.role !== 'assistant' || user.role !== 'user') continue;

      const assistantContent = this.normalizeContent(assistant);
      const userContent = this.normalizeContent(user);

      // Collect tool_use IDs from assistant
      const toolUseIds = new Set<string>();
      for (const block of assistantContent) {
        if (block.type === 'tool_use') {
          toolUseIds.add(block.id);
        }
      }

      // Collect tool_result IDs from user
      const toolResultRefIds = new Set<string>();
      for (const block of userContent) {
        if (block.type === 'tool_result') {
          toolResultRefIds.add(block.tool_use_id);
        }
      }

      // Remove tool_use blocks without matching tool_result
      assistant.content = assistantContent.filter(block => {
        if (block.type === 'tool_use') {
          return toolResultRefIds.has(block.id);
        }
        return true;
      });

      // Remove tool_result blocks without matching tool_use
      user.content = userContent.filter(block => {
        if (block.type === 'tool_result') {
          return toolUseIds.has(block.tool_use_id);
        }
        return true;
      });

      // If either message is now empty, inject placeholder
      if ((assistant.content as ContentBlock[]).length === 0) {
        assistant.content = [{ type: 'text', text: '[context pruned]' }];
      }
      if ((user.content as ContentBlock[]).length === 0) {
        user.content = [{ type: 'text', text: '[context pruned]' }];
      }
    }

    return messages;
  }

  /**
   * Normalize message content to always be ContentBlock[].
   */
  private normalizeContent(msg: Message): ContentBlock[] {
    if (typeof msg.content === 'string') {
      return [{ type: 'text', text: msg.content }];
    }
    return msg.content;
  }
}
