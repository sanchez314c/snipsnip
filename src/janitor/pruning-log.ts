/**
 * Pruning Log
 *
 * Maintains a sidecar log file alongside each session JSONL
 * recording what was pruned, when, and why. This enables
 * debugging and rollback if needed.
 */

import fs from 'node:fs';
import type { PruningStats, StageStats } from '../pruning/types.js';
import { createLogger } from '../utils/logger.js';

const logger = createLogger('pruning-log');

export interface PruningLogEntry {
  timestamp: string;
  sessionId: string;
  stats: PruningStats;
  stageDetails: StageStats[];
}

/**
 * Append a pruning record to the sidecar log.
 */
export async function logPruning(
  sessionPath: string,
  sessionId: string,
  stats: PruningStats,
  stageDetails: StageStats[],
): Promise<void> {
  const logPath = sessionPath.replace(/\.jsonl$/, '.pruning-log.jsonl');

  const entry: PruningLogEntry = {
    timestamp: new Date().toISOString(),
    sessionId,
    stats,
    stageDetails,
  };

  try {
    await fs.promises.appendFile(logPath, JSON.stringify(entry) + '\n', 'utf-8');
    logger.debug({ logPath }, 'Pruning log entry written');
  } catch (err) {
    logger.warn({ err, logPath }, 'Failed to write pruning log');
  }
}

/**
 * Read all pruning log entries for a session.
 */
export async function readPruningLog(sessionPath: string): Promise<PruningLogEntry[]> {
  const logPath = sessionPath.replace(/\.jsonl$/, '.pruning-log.jsonl');

  try {
    const content = await fs.promises.readFile(logPath, 'utf-8');
    return content
      .split('\n')
      .filter(l => l.trim())
      .map(l => JSON.parse(l) as PruningLogEntry);
  } catch {
    return [];
  }
}
