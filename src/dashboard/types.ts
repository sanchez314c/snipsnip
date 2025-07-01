/**
 * Dashboard Types
 *
 * Interfaces for the real-time dashboard persistence and aggregation system.
 */

import type { StageStats } from '../pruning/types.js';

/** Single log entry written to stats.jsonl */
export interface DashboardLogEntry {
  timestamp: string;
  sessionId: string;
  model: string;
  tokensBefore: number;
  tokensAfter: number;
  tokensSaved: number;
  estimatedCostSaved: number;
  durationMs: number;
  aggressiveness: string;
  budgetMet: boolean;
  stages: StageStats[];
  skipped: boolean;
}

/** Per-model aggregated stats */
export interface ModelStats {
  requests: number;
  tokensSaved: number;
  costSaved: number;
}

/** Per-session aggregated stats */
export interface SessionStats {
  model: string;
  requests: number;
  tokensBefore: number;
  tokensAfter: number;
  tokensSaved: number;
  costSaved: number;
  firstEventAt: string;
  lastEventAt: string;
}

/** Per-stage aggregated stats */
export interface StageAggregateStats {
  totalTokensSaved: number;
  totalBlocksModified: number;
  totalBlocksRemoved: number;
  invocations: number;
}

/** Lifetime aggregate counters */
export interface LifetimeStats {
  totalRequests: number;
  totalPruned: number;
  totalSkipped: number;
  totalTokensBefore: number;
  totalTokensAfter: number;
  totalTokensSaved: number;
  totalCostSaved: number;
  firstEventAt: string | null;
  lastEventAt: string | null;
}

/** Full aggregate snapshot saved to stats-aggregate.json */
export interface AggregateStats {
  lifetime: LifetimeStats;
  byModel: Record<string, ModelStats>;
  bySession: Record<string, SessionStats>;
  byStage: Record<string, StageAggregateStats>;
  recentEvents: DashboardLogEntry[];
}
