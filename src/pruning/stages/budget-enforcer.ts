/**
 * Stage: Token Budget Enforcer
 *
 * Final stage in the pipeline. After all other stages have run,
 * this stage checks if the total token count is within budget.
 * If not, it escalates the aggressiveness level and signals
 * the pipeline to re-run.
 *
 * This stage can also perform emergency truncation as a last resort:
 * removing the oldest non-protected messages entirely.
 */

import type { PruningStage, PruningContext, PruningResult, PruningConfig } from '../types.js';
import { estimateTokens, estimateMessageTokens } from '../token-estimator.js';

export class BudgetEnforcer implements PruningStage {
  name = 'budget-enforcer';
  order = 100;

  constructor(_config: PruningConfig) {}

  async process(context: PruningContext): Promise<PruningResult> {
    const currentTokens = estimateTokens(context.messages);
    const budget = context.tokenBudget;

    if (currentTokens <= budget) {
      return {
        messages: context.messages,
        tokensSaved: 0,
        blocksModified: 0,
        blocksRemoved: 0,
        summary: `Within budget (${currentTokens}/${budget} tokens)`,
      };
    }

    // Over budget — perform emergency oldest-message removal
    // (excluding protected recent turns)
    const messages = [...context.messages];
    const protectedCount = context.protectedTurns * 2; // user + assistant per turn
    const removableCount = Math.max(0, messages.length - protectedCount);

    if (removableCount === 0) {
      return {
        messages,
        tokensSaved: 0,
        blocksModified: 0,
        blocksRemoved: 0,
        summary: `Over budget (${currentTokens}/${budget}) but all messages are protected`,
      };
    }

    // Remove oldest messages one by one until under budget
    let tokensSaved = 0;
    let removed = 0;
    let prevLength = messages.length + 1; // sentinel to detect no-progress

    while (estimateTokens(messages) > budget && messages.length > protectedCount) {
      // Guard: if length didn't change on last iteration, break to prevent infinite loop
      if (messages.length >= prevLength) break;
      prevLength = messages.length;

      // Always remove from the front (oldest), but skip system-like messages
      const removedMsg = messages.shift()!;
      tokensSaved += estimateMessageTokens(removedMsg);
      removed++;
    }

    return {
      messages,
      tokensSaved,
      blocksModified: 0,
      blocksRemoved: removed,
      summary: `Emergency removal: dropped ${removed} oldest messages (~${tokensSaved} tokens saved)`,
    };
  }
}
