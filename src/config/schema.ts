/**
 * Configuration Schema
 *
 * Zod schema for snipsnip configuration with full validation.
 */

import { z } from 'zod';

export const AggressivenessSchema = z.enum(['gentle', 'moderate', 'aggressive', 'extreme']);

export const ProxyConfigSchema = z.object({
  port: z.number().int().min(1024).max(65535).default(7847),
  upstream: z.string().url().default('https://api.anthropic.com'),
  enabled: z.boolean().default(true),
});

export const StageConfigSchema = z.object({
  fileReads: z.object({
    enabled: z.boolean().default(true),
    keepLines: z.number().int().min(0).default(20),
    keepLastLines: z.number().int().min(0).default(10),
  }).default({}),
  bashOutput: z.object({
    enabled: z.boolean().default(true),
    keepLastLines: z.number().int().min(0).default(10),
    keepErrorLines: z.boolean().default(true),
  }).default({}),
  searchResults: z.object({
    enabled: z.boolean().default(true),
    keepFilenames: z.boolean().default(true),
    keepSnippetLines: z.number().int().min(0).default(1),
  }).default({}),
  failedTools: z.object({
    enabled: z.boolean().default(true),
    graceWindow: z.number().int().min(1).default(5),
  }).default({}),
  duplicateReads: z.object({
    enabled: z.boolean().default(true),
    keepLatest: z.boolean().default(true),
  }).default({}),
  subAgentOutputs: z.object({
    enabled: z.boolean().default(true),
    maxOutputLength: z.number().int().min(100).default(2000),
  }).default({}),
});

export const OllamaConfigSchema = z.object({
  enabled: z.boolean().default(false),
  model: z.string().default('llama3.2:3b'),
  endpoint: z.string().url().default('http://localhost:11434'),
});

export const PruningConfigSchema = z.object({
  strategy: z.enum(['heuristic', 'llm-assisted']).default('heuristic'),
  aggressiveness: AggressivenessSchema.default('moderate'),
  tokenBudget: z.number().int().min(10000).default(180000),
  protectedTurns: z.number().int().min(1).default(5),
  preserveSystemMessages: z.boolean().default(true),
  stages: StageConfigSchema.default({}),
  ollama: OllamaConfigSchema.default({}),
});

export const JanitorConfigSchema = z.object({
  enabled: z.boolean().default(false),
  hookPath: z.string().optional(),
  atomicWrites: z.boolean().default(true),
  pruningSidecar: z.boolean().default(true),
});

export const LoggingConfigSchema = z.object({
  level: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
  file: z.string().optional(),
});

export const DashboardConfigSchema = z.object({
  enabled: z.boolean().default(true),
});

export const AppConfigSchema = z.object({
  proxy: ProxyConfigSchema.default({}),
  pruning: PruningConfigSchema.default({}),
  janitor: JanitorConfigSchema.default({}),
  logging: LoggingConfigSchema.default({}),
  dashboard: DashboardConfigSchema.default({}),
});

export type AppConfig = z.infer<typeof AppConfigSchema>;
export type PruningConfig = z.infer<typeof PruningConfigSchema>;
