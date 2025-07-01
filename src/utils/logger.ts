/**
 * Logger
 *
 * Structured logging via pino. Each module creates a child logger
 * with its own name for easy filtering.
 */

import pino from 'pino';

const rootLogger = pino({
  level: process.env.SNIPSNIP_LOG_LEVEL ?? 'info',
  transport: process.stdout.isTTY
    ? { target: 'pino-pretty', options: { colorize: true } }
    : undefined,
});

export function createLogger(name: string): pino.Logger {
  return rootLogger.child({ module: name });
}
