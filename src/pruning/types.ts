/**
 * Pruning Pipeline Types
 *
 * Interfaces for the modular pruning pipeline system.
 */

import type { Message } from '../claude/message-types.js';

// --- Aggressiveness Levels ---

export type Aggressiveness = 'gentle' | 'moderate' | 'aggressive' | 'extreme';

// --- Pruning Stage Interface ---

export interface PruningStage {
  /** Human-readable name for logging */
  name: string;
  /** Processing order (lower = earlier) */
  order: number;
  /** Process messages and return pruned version */
  process(context: PruningContext): Promise<PruningResult>;
}

// --- Pruning Context ---

export interface PruningContext {
  /** Current messages array (mutated through pipeline) */
  messages: Message[];
  /** Original messages before any pruning (immutable reference for protect-recent) */
  originalMessages: Message[];
  /** Current aggressiveness level */
  aggressiveness: Aggressiveness;
  /** Target token budget */
  tokenBudget: number;
  /** Estimated current token count */
  estimatedTokens: number;
  /** Number of recent turns to protect */
  protectedTurns: number;
  /** Running stats for this pruning pass */
  stats: PruningStats;
  /** Full pipeline configuration */
  config: PruningConfig;
}

// --- Pruning Result ---

export interface PruningResult {
  /** The (possibly modified) messages array */
  messages: Message[];
  /** Number of tokens saved by this stage */
  tokensSaved: number;
  /** Number of content blocks modified */
  blocksModified: number;
  /** Number of content blocks removed */
  blocksRemoved: number;
  /** Human-readable summary of what was done */
  summary: string;
}

// --- Pruning Stats ---

export interface PruningStats {
  /** Total tokens before pruning */
  tokensBefore: number;
  /** Total tokens after pruning */
  tokensAfter: number;
  /** Per-stage breakdown */
  stages: StageStats[];
  /** Total time in ms */
  durationMs: number;
  /** Aggressiveness level used */
  aggressiveness: Aggressiveness;
  /** Whether budget was met */
  budgetMet: boolean;
}

export interface StageStats {
  name: string;
  tokensSaved: number;
  blocksModified: number;
  blocksRemoved: number;
  durationMs: number;
}

// --- Pruning Configuration ---

export interface PruningConfig {
  strategy: 'heuristic' | 'llm-assisted';
  aggressiveness: Aggressiveness;
  tokenBudget: number;
  protectedTurns: number;
  preserveSystemMessages: boolean;
  stages: {
    fileReads: {
      enabled: boolean;
      keepLines: number;
      keepLastLines: number;
    };
    bashOutput: {
      enabled: boolean;
      keepLastLines: number;
      keepErrorLines: boolean;
    };
    searchResults: {
      enabled: boolean;
      keepFilenames: boolean;
      keepSnippetLines: number;
    };
    failedTools: {
      enabled: boolean;
      graceWindow: number; // only remove if retry within N turns
    };
    duplicateReads: {
      enabled: boolean;
      keepLatest: boolean;
    };
    subAgentOutputs: {
      enabled: boolean;
      maxOutputLength: number;
    };
  };
  ollama: {
    enabled: boolean;
    model: string;
    endpoint: string;
  };
}

// --- Aggressiveness Presets ---

export const AGGRESSIVENESS_PRESETS: Record<Aggressiveness, Partial<PruningConfig['stages']>> = {
  gentle: {
    fileReads: { enabled: true, keepLines: 50, keepLastLines: 20 },
    bashOutput: { enabled: true, keepLastLines: 20, keepErrorLines: true },
    searchResults: { enabled: false, keepFilenames: true, keepSnippetLines: 3 },
    failedTools: { enabled: true, graceWindow: 3 },
    duplicateReads: { enabled: true, keepLatest: true },
    subAgentOutputs: { enabled: false, maxOutputLength: 5000 },
  },
  moderate: {
    fileReads: { enabled: true, keepLines: 20, keepLastLines: 10 },
    bashOutput: { enabled: true, keepLastLines: 10, keepErrorLines: true },
    searchResults: { enabled: true, keepFilenames: true, keepSnippetLines: 1 },
    failedTools: { enabled: true, graceWindow: 5 },
    duplicateReads: { enabled: true, keepLatest: true },
    subAgentOutputs: { enabled: true, maxOutputLength: 2000 },
  },
  aggressive: {
    fileReads: { enabled: true, keepLines: 10, keepLastLines: 5 },
    bashOutput: { enabled: true, keepLastLines: 5, keepErrorLines: true },
    searchResults: { enabled: true, keepFilenames: true, keepSnippetLines: 0 },
    failedTools: { enabled: true, graceWindow: 10 },
    duplicateReads: { enabled: true, keepLatest: true },
    subAgentOutputs: { enabled: true, maxOutputLength: 500 },
  },
  extreme: {
    fileReads: { enabled: true, keepLines: 5, keepLastLines: 3 },
    bashOutput: { enabled: true, keepLastLines: 3, keepErrorLines: true },
    searchResults: { enabled: true, keepFilenames: true, keepSnippetLines: 0 },
    failedTools: { enabled: true, graceWindow: 20 },
    duplicateReads: { enabled: true, keepLatest: true },
    subAgentOutputs: { enabled: true, maxOutputLength: 200 },
  },
};
