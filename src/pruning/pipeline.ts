/**
 * Pruning Pipeline
 *
 * Orchestrates the execution of pruning stages in order.
 * Each stage receives the current messages array and returns
 * a (possibly modified) version.
 *
 * Includes budget escalation: if the first pass doesn't meet the
 * token budget, the pipeline re-runs at a higher aggressiveness level
 * (up to 3 escalation attempts).
 */

import { estimateTokens } from './token-estimator.js';
import { createLogger } from '../utils/logger.js';
import type { Message } from '../claude/message-types.js';
import type {
  PruningConfig,
  PruningStage,
  PruningContext,
  Aggressiveness,
  StageStats,
} from './types.js';

// Import stages
import { DeduplicateReads } from './stages/deduplicate-reads.js';
import { RemoveFailed } from './stages/remove-failed.js';
import { CompressResults } from './stages/compress-results.js';
import { TruncateBash } from './stages/truncate-bash.js';
import { SummarizeFiles } from './stages/summarize-files.js';
import { CollapseSubagents } from './stages/collapse-subagents.js';
import { ProtectRecent } from './stages/protect-recent.js';
import { MessageRepair } from './stages/message-repair.js';
import { BudgetEnforcer } from './stages/budget-enforcer.js';

const logger = createLogger('pipeline');

const AGGRESSIVENESS_ORDER: Aggressiveness[] = ['gentle', 'moderate', 'aggressive', 'extreme'];
const MAX_ESCALATIONS = 3;

export interface PipelineResult {
  messages: Message[];
  stageStats: StageStats[];
}

export interface Pipeline {
  process(messages: Message[]): Promise<PipelineResult>;
}

export function createPipeline(config: PruningConfig): Pipeline {
  return {
    async process(messages: Message[]): Promise<PipelineResult> {
      const originalMessages = structuredClone(messages);
      let currentAggressiveness = config.aggressiveness;
      let allStageStats: StageStats[] = [];
      let currentMessages = structuredClone(messages);
      let escalations = 0;

      while (escalations <= MAX_ESCALATIONS) {
        // Build stage config with current aggressiveness
        const stageConfig: PruningConfig = {
          ...config,
          aggressiveness: currentAggressiveness,
        };

        // Build ordered stage list
        const stages: PruningStage[] = [
          new DeduplicateReads(stageConfig),
          new RemoveFailed(stageConfig),
          new CompressResults(stageConfig),
          new TruncateBash(stageConfig),
          new SummarizeFiles(stageConfig),
          new CollapseSubagents(stageConfig),
          new ProtectRecent(stageConfig),
          new MessageRepair(stageConfig),
          new BudgetEnforcer(stageConfig),
        ].sort((a, b) => a.order - b.order);

        const stageStats: StageStats[] = [];

        const context: PruningContext = {
          messages: currentMessages,
          originalMessages,
          aggressiveness: currentAggressiveness,
          tokenBudget: config.tokenBudget,
          estimatedTokens: estimateTokens(currentMessages),
          protectedTurns: config.protectedTurns,
          stats: {
            tokensBefore: estimateTokens(currentMessages),
            tokensAfter: 0,
            stages: [],
            durationMs: 0,
            aggressiveness: currentAggressiveness,
            budgetMet: false,
          },
          config: stageConfig,
        };

        for (const stage of stages) {
          const stageStart = Date.now();

          logger.debug({ stage: stage.name, aggressiveness: currentAggressiveness }, 'Running pruning stage');

          context.messages = currentMessages;
          context.estimatedTokens = estimateTokens(currentMessages);

          const result = await stage.process(context);

          currentMessages = result.messages;

          const stageStat: StageStats = {
            name: stage.name,
            tokensSaved: result.tokensSaved,
            blocksModified: result.blocksModified,
            blocksRemoved: result.blocksRemoved,
            durationMs: Date.now() - stageStart,
          };
          stageStats.push(stageStat);

          if (result.tokensSaved > 0) {
            logger.info({
              stage: stage.name,
              tokensSaved: result.tokensSaved,
              blocksModified: result.blocksModified,
              blocksRemoved: result.blocksRemoved,
            }, result.summary);
          }
        }

        allStageStats = [...allStageStats, ...stageStats];

        // Check if budget is met
        const currentTokens = estimateTokens(currentMessages);
        if (currentTokens <= config.tokenBudget) {
          logger.info({
            tokens: currentTokens,
            budget: config.tokenBudget,
            aggressiveness: currentAggressiveness,
            escalations,
          }, 'Budget met');
          break;
        }

        // Try to escalate aggressiveness
        const currentIdx = AGGRESSIVENESS_ORDER.indexOf(currentAggressiveness);
        if (currentIdx >= AGGRESSIVENESS_ORDER.length - 1) {
          logger.warn({
            tokens: currentTokens,
            budget: config.tokenBudget,
          }, 'Budget not met at maximum aggressiveness');
          break;
        }

        escalations++;
        currentAggressiveness = AGGRESSIVENESS_ORDER[currentIdx + 1];
        logger.info({
          from: AGGRESSIVENESS_ORDER[currentIdx],
          to: currentAggressiveness,
          escalation: escalations,
          tokens: currentTokens,
          budget: config.tokenBudget,
        }, 'Escalating aggressiveness');

        // Re-run pipeline on already-pruned messages (progressive pruning)
      }

      return { messages: currentMessages, stageStats: allStageStats };
    },
  };
}
