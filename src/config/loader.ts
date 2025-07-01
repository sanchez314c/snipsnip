/**
 * Config Loader
 *
 * Loads configuration from file, environment variables, and defaults.
 * Priority: CLI flags > env vars > config file > defaults.
 */

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { AppConfigSchema, type AppConfig } from './schema.js';
import { createLogger } from '../utils/logger.js';

const logger = createLogger('config');

const DEFAULT_CONFIG_PATH = path.join(os.homedir(), '.config', 'snipsnip', 'config.json');

export async function loadConfig(configPath?: string): Promise<AppConfig> {
  const filePath = configPath ?? DEFAULT_CONFIG_PATH;
  let fileConfig: Record<string, unknown> = {};

  // Try to load from file
  try {
    if (fs.existsSync(filePath)) {
      const raw = await fs.promises.readFile(filePath, 'utf-8');
      fileConfig = JSON.parse(raw);
      logger.info({ path: filePath }, 'Loaded config file');
    } else {
      logger.debug({ path: filePath }, 'No config file found, using defaults');
    }
  } catch (err) {
    logger.warn({ err, path: filePath }, 'Failed to load config file, using defaults');
  }

  // Apply environment variable overrides
  // Build proxy and pruning overrides incrementally to avoid accidentally
  // dropping keys set by a previous env var (e.g., PORT set before UPSTREAM).
  const proxyOverrides: Record<string, unknown> = { ...(fileConfig.proxy as object ?? {}) };
  const pruningOverrides: Record<string, unknown> = { ...(fileConfig.pruning as object ?? {}) };
  let hasProxyOverride = false;
  let hasPruningOverride = false;

  if (process.env.SNIPSNIP_PORT) {
    const port = parseInt(process.env.SNIPSNIP_PORT, 10);
    if (!Number.isNaN(port) && port >= 1024 && port <= 65535) {
      proxyOverrides.port = port;
      hasProxyOverride = true;
    } else {
      logger.warn({ value: process.env.SNIPSNIP_PORT }, 'SNIPSNIP_PORT is invalid — ignoring');
    }
  }
  if (process.env.SNIPSNIP_UPSTREAM) {
    proxyOverrides.upstream = process.env.SNIPSNIP_UPSTREAM;
    hasProxyOverride = true;
  }
  if (process.env.SNIPSNIP_AGGRESSIVENESS) {
    pruningOverrides.aggressiveness = process.env.SNIPSNIP_AGGRESSIVENESS;
    hasPruningOverride = true;
  }
  if (process.env.SNIPSNIP_TOKEN_BUDGET) {
    const budget = parseInt(process.env.SNIPSNIP_TOKEN_BUDGET, 10);
    if (!Number.isNaN(budget) && budget > 0) {
      pruningOverrides.tokenBudget = budget;
      hasPruningOverride = true;
    } else {
      logger.warn({ value: process.env.SNIPSNIP_TOKEN_BUDGET }, 'SNIPSNIP_TOKEN_BUDGET is invalid — ignoring');
    }
  }

  const envOverrides: Record<string, unknown> = {};
  if (hasProxyOverride) envOverrides.proxy = proxyOverrides;
  if (hasPruningOverride) envOverrides.pruning = pruningOverrides;
  if (process.env.SNIPSNIP_LOG_LEVEL) {
    envOverrides.logging = { ...(fileConfig.logging as object ?? {}), level: process.env.SNIPSNIP_LOG_LEVEL };
  }

  // Merge: file config + env overrides
  const merged = { ...fileConfig, ...envOverrides };

  // Validate and apply defaults via Zod
  const config = AppConfigSchema.parse(merged);

  logger.debug({ config }, 'Final configuration');
  return config;
}

export async function writeDefaultConfig(): Promise<string> {
  const config = AppConfigSchema.parse({});
  const configDir = path.dirname(DEFAULT_CONFIG_PATH);
  await fs.promises.mkdir(configDir, { recursive: true });
  await fs.promises.writeFile(DEFAULT_CONFIG_PATH, JSON.stringify(config, null, 2));
  return DEFAULT_CONFIG_PATH;
}
