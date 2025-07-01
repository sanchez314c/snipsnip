/**
 * Request Interceptor
 *
 * Parses the Claude API request body, extracts the messages array,
 * runs it through the pruning pipeline, and reconstructs the request.
 *
 * Includes early-exit optimization: if estimated tokens are well under
 * budget, the pipeline is skipped entirely to minimize latency.
 */

import { createPipeline } from '../pruning/pipeline.js';
import { estimateTokens } from '../pruning/token-estimator.js';
import { createLogger } from '../utils/logger.js';
import type { MessagesRequest } from '../claude/message-types.js';
import type { PruningConfig, PruningStats } from '../pruning/types.js';

const logger = createLogger('interceptor');

/** Below this ratio of budget utilization, skip pipeline entirely */
const SKIP_THRESHOLD = 0.50;

export interface InterceptResult {
  body: Buffer;
  stats: PruningStats;
  model: string;
}

export async function interceptRequest(
  rawBody: Buffer,
  pruningConfig: PruningConfig,
  dryRun: boolean = false,
): Promise<InterceptResult> {
  const startTime = Date.now();

  // Parse the request — guard against malformed or non-messages payloads
  let request: MessagesRequest;
  try {
    request = JSON.parse(rawBody.toString('utf-8')) as MessagesRequest;
  } catch (err) {
    throw new Error(`Failed to parse request body as JSON: ${String(err)}`);
  }

  if (!request || !Array.isArray(request.messages)) {
    // Not a messages request we can prune — pass through unchanged
    const durationMs = Date.now() - startTime;
    return {
      body: rawBody,
      model: request?.model ?? 'unknown',
      stats: {
        tokensBefore: 0,
        tokensAfter: 0,
        stages: [],
        durationMs,
        aggressiveness: pruningConfig.aggressiveness,
        budgetMet: true,
      },
    };
  }

  const messageCount = request.messages.length;
  const tokensBefore = estimateTokens(request.messages);
  const budgetRatio = tokensBefore / pruningConfig.tokenBudget;

  logger.debug({
    model: request.model,
    messageCount,
    tokensBefore,
    budgetRatio: budgetRatio.toFixed(2),
    stream: request.stream,
  }, 'Intercepted messages request');

  // Early exit: well under budget, skip pipeline entirely
  if (budgetRatio < SKIP_THRESHOLD) {
    const durationMs = Date.now() - startTime;
    logger.debug({ budgetRatio: budgetRatio.toFixed(2) }, 'Under budget threshold — skipping pipeline');
    return {
      body: rawBody,
      model: request.model,
      stats: {
        tokensBefore,
        tokensAfter: tokensBefore,
        stages: [],
        durationMs,
        aggressiveness: pruningConfig.aggressiveness,
        budgetMet: true,
      },
    };
  }

  // Run the pruning pipeline
  const pipeline = createPipeline(pruningConfig);
  const result = await pipeline.process(request.messages);

  const tokensAfter = estimateTokens(result.messages);
  const durationMs = Date.now() - startTime;

  const stats: PruningStats = {
    tokensBefore,
    tokensAfter,
    stages: result.stageStats,
    durationMs,
    aggressiveness: pruningConfig.aggressiveness,
    budgetMet: tokensAfter <= pruningConfig.tokenBudget,
  };

  // In dry-run mode, return the original body but still log stats
  if (dryRun) {
    logger.info({ stats }, '[DRY RUN] Would have pruned');
    return { body: rawBody, model: request.model, stats };
  }

  // Reconstruct the request with pruned messages
  request.messages = result.messages;
  const prunedBody = Buffer.from(JSON.stringify(request), 'utf-8');

  logger.info({
    messagesBefore: messageCount,
    messagesAfter: result.messages.length,
    tokensSaved: tokensBefore - tokensAfter,
    reductionPct: ((1 - tokensAfter / tokensBefore) * 100).toFixed(1) + '%',
    durationMs,
  }, 'Request pruned');

  return { body: prunedBody, model: request.model, stats };
}
