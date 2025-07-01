/**
 * Default Configuration
 *
 * Provides the default configuration values for snipsnip.
 * These are also defined in the Zod schema defaults,
 * but this file serves as a readable reference.
 */

import type { AppConfig } from './schema.js';

export const DEFAULT_CONFIG: AppConfig = {
  proxy: {
    port: 7847,
    upstream: 'https://api.anthropic.com',
    enabled: true,
  },
  pruning: {
    strategy: 'heuristic',
    aggressiveness: 'moderate',
    tokenBudget: 180000,
    protectedTurns: 5,
    preserveSystemMessages: true,
    stages: {
      fileReads: { enabled: true, keepLines: 20, keepLastLines: 10 },
      bashOutput: { enabled: true, keepLastLines: 10, keepErrorLines: true },
      searchResults: { enabled: true, keepFilenames: true, keepSnippetLines: 1 },
      failedTools: { enabled: true, graceWindow: 5 },
      duplicateReads: { enabled: true, keepLatest: true },
      subAgentOutputs: { enabled: true, maxOutputLength: 2000 },
    },
    ollama: {
      enabled: false,
      model: 'llama3.2:3b',
      endpoint: 'http://localhost:11434',
    },
  },
  janitor: {
    enabled: false,
    atomicWrites: true,
    pruningSidecar: true,
  },
  logging: {
    level: 'info',
  },
  dashboard: {
    enabled: true,
  },
};
