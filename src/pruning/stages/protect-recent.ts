/**
 * Stage: Protect Recent Turns
 *
 * Ensures that the last N turns of conversation are never modified.
 * Compares current messages against the original (pre-pruning) messages
 * and restores any protected turns that were altered.
 *
 * A "turn" = one user message + one assistant response = 2 messages.
 */

import type { PruningStage, PruningContext, PruningResult, PruningConfig } from '../types.js';
import { estimateTokens } from '../token-estimator.js';

export class ProtectRecent implements PruningStage {
  name = 'protect-recent';
  order = 90;

  constructor(_config: PruningConfig) {}

  async process(context: PruningContext): Promise<PruningResult> {
    const protectedCount = context.protectedTurns * 2; // user + assistant per turn
    const originals = context.originalMessages;

    if (!originals || originals.length === 0) {
      return {
        messages: context.messages,
        tokensSaved: 0,
        blocksModified: 0,
        blocksRemoved: 0,
        summary: 'No original messages available for protection',
      };
    }

    // If the conversation is shorter than protected window, protect everything
    if (originals.length <= protectedCount) {
      return {
        messages: structuredClone(originals),
        tokensSaved: 0,
        blocksModified: 0,
        blocksRemoved: 0,
        summary: `Conversation shorter than protected window (${originals.length} msgs) — all protected`,
      };
    }

    const messages = context.messages;

    // The protected zone is the LAST protectedCount messages from the originals
    const protectedOriginals = originals.slice(-protectedCount);

    // The non-protected zone is everything before that — use pruned version
    const prunedPrefix = messages.slice(0, messages.length - protectedCount);

    // Stitch: pruned prefix + original protected tail
    const result = [...prunedPrefix, ...structuredClone(protectedOriginals)];

    // Calculate token delta
    const tokensBefore = estimateTokens(messages);
    const tokensAfter = estimateTokens(result);
    // Protected turns may increase tokens (restoring pruned content)
    // That's correct — protection takes priority over savings
    const tokensDelta = tokensBefore - tokensAfter;

    return {
      messages: result,
      tokensSaved: tokensDelta, // may be negative (restoration costs tokens)
      blocksModified: 0,
      blocksRemoved: 0,
      summary: `Protected last ${context.protectedTurns} turns (${protectedCount} messages restored from original)`,
    };
  }
}
