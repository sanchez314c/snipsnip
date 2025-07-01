/**
 * Stats Store
 *
 * Persistent statistics storage for the dashboard.
 * Appends each pruning event to a JSONL file and maintains
 * an in-memory aggregate for fast dashboard serving.
 *
 * Periodically snapshots the aggregate to JSON for fast cold starts.
 */

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { createLogger } from '../utils/logger.js';
import { atomicWrite } from '../janitor/file-writer.js';
import { estimateCostSaved } from './pricing.js';
import type { PruningStats } from '../pruning/types.js';
import type { DashboardLogEntry, AggregateStats } from './types.js';
import type { SSEEmitter } from './sse-emitter.js';

const logger = createLogger('stats-store');

const CONFIG_DIR = path.join(os.homedir(), '.config', 'snipsnip');
const JSONL_PATH = path.join(CONFIG_DIR, 'stats.jsonl');
const SNAPSHOT_PATH = path.join(CONFIG_DIR, 'stats-aggregate.json');

const MAX_RECENT_EVENTS = 50;
const MAX_SESSIONS_TRACKED = 500; // cap to prevent unbounded memory growth
const SNAPSHOT_INTERVAL = 10; // save snapshot every N events

export class StatsStore {
  private aggregate: AggregateStats;
  private eventsSinceSnapshot = 0;
  private sseEmitter: SSEEmitter | null = null;
  private initPromise: Promise<void> | null = null;

  constructor() {
    this.aggregate = StatsStore.emptyAggregate();
  }

  /** Wire up SSE emitter for real-time push */
  setSSEEmitter(emitter: SSEEmitter): void {
    this.sseEmitter = emitter;
  }

  /** Load persisted data on startup (idempotent — safe to call multiple times) */
  async initialize(): Promise<void> {
    if (this.initPromise) return this.initPromise;
    this.initPromise = this._initialize();
    return this.initPromise;
  }

  private async _initialize(): Promise<void> {
    await fs.promises.mkdir(CONFIG_DIR, { recursive: true });

    // Fast path: load snapshot
    if (fs.existsSync(SNAPSHOT_PATH)) {
      try {
        const raw = await fs.promises.readFile(SNAPSHOT_PATH, 'utf-8');
        const parsed = JSON.parse(raw) as AggregateStats;
        this.aggregate = parsed;
        logger.info('Loaded aggregate snapshot');
        return;
      } catch (err) {
        logger.warn({ err }, 'Failed to load aggregate snapshot, rebuilding from JSONL');
      }
    }

    // Cold start: rebuild from JSONL
    if (fs.existsSync(JSONL_PATH)) {
      try {
        const raw = await fs.promises.readFile(JSONL_PATH, 'utf-8');
        const lines = raw.trim().split('\n').filter(Boolean);
        this.aggregate = StatsStore.emptyAggregate();

        for (const line of lines) {
          try {
            const entry = JSON.parse(line) as DashboardLogEntry;
            this.applyEntry(entry);
          } catch {
            logger.debug('Skipping malformed JSONL line');
          }
        }

        logger.info({ events: lines.length }, 'Rebuilt aggregate from JSONL');
        await this.saveSnapshot();
      } catch (err) {
        logger.warn({ err }, 'Failed to rebuild from JSONL');
      }
    } else {
      logger.info('No existing stats — starting fresh');
    }
  }

  /** Record a new pruning event */
  async record(
    model: string,
    stats: PruningStats,
    skipped: boolean,
    sessionId?: string,
  ): Promise<void> {
    const tokensSaved = stats.tokensBefore - stats.tokensAfter;
    const costSaved = estimateCostSaved(model, tokensSaved);

    const entry: DashboardLogEntry = {
      timestamp: new Date().toISOString(),
      sessionId: sessionId ?? 'unknown',
      model,
      tokensBefore: stats.tokensBefore,
      tokensAfter: stats.tokensAfter,
      tokensSaved,
      estimatedCostSaved: costSaved,
      durationMs: stats.durationMs,
      aggressiveness: stats.aggressiveness,
      budgetMet: stats.budgetMet,
      stages: stats.stages,
      skipped,
    };

    // Append to JSONL
    try {
      await fs.promises.appendFile(JSONL_PATH, JSON.stringify(entry) + '\n', 'utf-8');
    } catch (err) {
      logger.error({ err }, 'Failed to append to stats JSONL');
    }

    // Update in-memory aggregate
    this.applyEntry(entry);

    // Periodic snapshot
    this.eventsSinceSnapshot++;
    if (this.eventsSinceSnapshot >= SNAPSHOT_INTERVAL) {
      await this.saveSnapshot();
      this.eventsSinceSnapshot = 0;
    }

    // Push to SSE subscribers
    if (this.sseEmitter) {
      this.sseEmitter.broadcast('update', entry);
    }
  }

  /** Get current aggregate stats */
  getStats(): AggregateStats {
    return this.aggregate;
  }

  /** Save aggregate snapshot to disk */
  async saveSnapshot(): Promise<void> {
    try {
      await atomicWrite(SNAPSHOT_PATH, JSON.stringify(this.aggregate, null, 2), false);
      logger.debug('Aggregate snapshot saved');
    } catch (err) {
      logger.error({ err }, 'Failed to save aggregate snapshot');
    }
  }

  /** Apply a single entry to the in-memory aggregate */
  private applyEntry(entry: DashboardLogEntry): void {
    const { lifetime, byModel, bySession, byStage, recentEvents } = this.aggregate;

    // Lifetime counters
    lifetime.totalRequests++;
    if (entry.skipped) {
      lifetime.totalSkipped++;
    } else {
      lifetime.totalPruned++;
    }
    lifetime.totalTokensBefore += entry.tokensBefore;
    lifetime.totalTokensAfter += entry.tokensAfter;
    lifetime.totalTokensSaved += entry.tokensSaved;
    lifetime.totalCostSaved += entry.estimatedCostSaved;
    if (!lifetime.firstEventAt) lifetime.firstEventAt = entry.timestamp;
    lifetime.lastEventAt = entry.timestamp;

    // By model
    if (!byModel[entry.model]) {
      byModel[entry.model] = { requests: 0, tokensSaved: 0, costSaved: 0 };
    }
    byModel[entry.model].requests++;
    byModel[entry.model].tokensSaved += entry.tokensSaved;
    byModel[entry.model].costSaved += entry.estimatedCostSaved;

    // By session — evict oldest session if cap exceeded
    if (!bySession[entry.sessionId]) {
      const sessionKeys = Object.keys(bySession);
      if (sessionKeys.length >= MAX_SESSIONS_TRACKED) {
        // Remove the session with the oldest lastEventAt
        let oldestKey = sessionKeys[0];
        for (const key of sessionKeys) {
          if (bySession[key].lastEventAt < bySession[oldestKey].lastEventAt) {
            oldestKey = key;
          }
        }
        delete bySession[oldestKey];
      }
      bySession[entry.sessionId] = {
        model: entry.model,
        requests: 0,
        tokensBefore: 0,
        tokensAfter: 0,
        tokensSaved: 0,
        costSaved: 0,
        firstEventAt: entry.timestamp,
        lastEventAt: entry.timestamp,
      };
    }
    const sess = bySession[entry.sessionId];
    sess.requests++;
    sess.model = entry.model;
    sess.tokensBefore += entry.tokensBefore;
    sess.tokensAfter += entry.tokensAfter;
    sess.tokensSaved += entry.tokensSaved;
    sess.costSaved += entry.estimatedCostSaved;
    sess.lastEventAt = entry.timestamp;

    // By stage
    for (const stage of entry.stages) {
      if (!byStage[stage.name]) {
        byStage[stage.name] = {
          totalTokensSaved: 0,
          totalBlocksModified: 0,
          totalBlocksRemoved: 0,
          invocations: 0,
        };
      }
      byStage[stage.name].totalTokensSaved += stage.tokensSaved;
      byStage[stage.name].totalBlocksModified += stage.blocksModified;
      byStage[stage.name].totalBlocksRemoved += stage.blocksRemoved;
      byStage[stage.name].invocations++;
    }

    // Recent events ring buffer
    recentEvents.push(entry);
    if (recentEvents.length > MAX_RECENT_EVENTS) {
      recentEvents.shift();
    }
  }

  /** Create an empty aggregate structure */
  static emptyAggregate(): AggregateStats {
    return {
      lifetime: {
        totalRequests: 0,
        totalPruned: 0,
        totalSkipped: 0,
        totalTokensBefore: 0,
        totalTokensAfter: 0,
        totalTokensSaved: 0,
        totalCostSaved: 0,
        firstEventAt: null,
        lastEventAt: null,
      },
      byModel: {},
      bySession: {},
      byStage: {},
      recentEvents: [],
    };
  }
}
