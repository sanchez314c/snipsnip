/**
 * Proxy Server
 *
 * Local HTTP server that intercepts Claude Code API requests,
 * runs the pruning pipeline on the messages array, and forwards
 * the optimized request to the Anthropic API.
 *
 * Streaming responses (SSE) are passed through without modification.
 * Dashboard routes are served on the same port.
 */

import http from 'node:http';
import https from 'node:https';
import { URL } from 'node:url';
import fs from 'node:fs';
import nodePath from 'node:path';
import os from 'node:os';
import { createLogger } from '../utils/logger.js';
import { interceptRequest } from './interceptor.js';
import { StatsStore } from '../dashboard/stats-store.js';
import { SSEEmitter } from '../dashboard/sse-emitter.js';
import { handleDashboardRequest } from '../dashboard/api-routes.js';
import type { AppConfig } from '../config/schema.js';

const logger = createLogger('proxy');

let server: http.Server | null = null;
let pidFilePath: string | null = null;

// Exported reference updated after startProxy() resolves
let _statsStore: StatsStore | null = null;
export function getStatsStore(): StatsStore | null { return _statsStore; }

export async function startProxy(config: AppConfig, dryRun: boolean = false): Promise<void> {
  const { port, upstream } = config.proxy;
  const upstreamUrl = new URL(upstream);

  // Initialize dashboard subsystem
  const store = new StatsStore();
  const emitter = new SSEEmitter();
  store.setSSEEmitter(emitter);

  if (config.dashboard.enabled) {
    await store.initialize();
    logger.info('Dashboard initialized — available at /dashboard');
  }
  _statsStore = store;

  server = http.createServer(async (req, res) => {
    const startTime = Date.now();
    const reqPath = req.url ?? '/';

    // Dashboard routes take priority (GET only, no body buffering needed)
    if (config.dashboard.enabled && req.method === 'GET') {
      if (handleDashboardRequest(req, res, store, emitter)) {
        return;
      }
    }

    logger.info({ method: req.method, path: reqPath }, 'Incoming request');

    // Only intercept POST /v1/messages (strip query string for matching)
    const pathWithoutQuery = reqPath.split('?')[0];
    const shouldIntercept = req.method === 'POST' && pathWithoutQuery === '/v1/messages';

    try {
      // Buffer the incoming request body
      const chunks: Uint8Array[] = [];
      for await (const chunk of req) {
        chunks.push(chunk as Uint8Array);
      }
      const originalBody: Buffer = Buffer.concat(chunks);
      let body: Buffer = originalBody;

      // Run pruning pipeline on messages endpoint
      if (shouldIntercept) {
        const result = await interceptRequest(body, config.pruning, dryRun);
        body = result.body;

        const skipped = result.stats.tokensBefore === result.stats.tokensAfter;

        logger.info({
          tokensBefore: result.stats.tokensBefore,
          tokensAfter: result.stats.tokensAfter,
          saved: result.stats.tokensBefore - result.stats.tokensAfter,
          durationMs: result.stats.durationMs,
          aggressiveness: result.stats.aggressiveness,
        }, 'Pruning complete');

        // Record stats for dashboard
        if (config.dashboard.enabled) {
          // Extract session ID from the ORIGINAL (pre-prune) body
          let sessionId: string | undefined;
          try {
            const parsed = JSON.parse(originalBody.toString('utf-8')) as Record<string, unknown>;
            const metadata = parsed?.metadata as Record<string, unknown> | undefined;
            sessionId = typeof metadata?.session_id === 'string' ? metadata.session_id : undefined;
          } catch { /* ignore parse errors */ }

          store.record(result.model, result.stats, skipped, sessionId).catch((err) => {
            logger.error({ err }, 'Failed to record dashboard stats');
          });
        }
      }

      // Forward to upstream
      const upstreamReq = https.request({
        hostname: upstreamUrl.hostname,
        port: upstreamUrl.port || 443,
        path: reqPath,
        method: req.method,
        headers: {
          ...req.headers,
          host: upstreamUrl.hostname,
          'content-length': body.length.toString(),
        },
      }, (upstreamRes) => {
        // Pass through status and headers
        res.writeHead(upstreamRes.statusCode ?? 200, upstreamRes.headers);
        // Stream the response directly (handles SSE transparently)
        upstreamRes.pipe(res);
      });

      upstreamReq.on('error', (err) => {
        logger.error({ err }, 'Upstream request failed');
        if (!res.headersSent) {
          res.writeHead(502);
          res.end(JSON.stringify({ error: 'Upstream connection failed' }));
        }
      });

      upstreamReq.write(body);
      upstreamReq.end();

      logger.debug({ durationMs: Date.now() - startTime }, 'Request forwarded');
    } catch (err) {
      logger.error({ err }, 'Proxy error');
      if (!res.headersSent) {
        res.writeHead(500);
        res.end(JSON.stringify({ error: 'Internal proxy error' }));
      }
    }
  });

  server.listen(port, '127.0.0.1', () => {
    logger.info({ port, upstream }, 'snipsnip proxy listening');
    logger.info(`Launch Claude Code with: ANTHROPIC_BASE_URL=http://localhost:${port} claude`);
    if (config.dashboard.enabled) {
      logger.info(`Dashboard: http://localhost:${port}/dashboard`);
    }
  });

  // Write PID file for stop command
  pidFilePath = nodePath.join(os.homedir(), '.config', 'snipsnip', 'proxy.pid');
  await fs.promises.mkdir(nodePath.dirname(pidFilePath), { recursive: true });
  await fs.promises.writeFile(pidFilePath, process.pid.toString());

  // Graceful shutdown
  const shutdown = async () => {
    logger.info('Shutting down proxy');
    // Save final snapshot before exit
    if (config.dashboard.enabled && _statsStore) {
      await _statsStore.saveSnapshot();
      logger.info('Final dashboard snapshot saved');
    }
    server?.close();
    if (pidFilePath) {
      try { fs.unlinkSync(pidFilePath); } catch { /* already removed */ }
    }
    process.exit(0);
  };
  process.on('SIGINT', () => { void shutdown(); });
  process.on('SIGTERM', () => { void shutdown(); });
  process.on('uncaughtException', (err) => {
    logger.error({ err }, 'Uncaught exception in proxy');
  });
  process.on('unhandledRejection', (reason) => {
    logger.error({ err: reason }, 'Unhandled rejection in proxy');
  });
}

export async function stopProxy(): Promise<void> {
  const pidPath = nodePath.join(os.homedir(), '.config', 'snipsnip', 'proxy.pid');

  try {
    const pid = parseInt(await fs.promises.readFile(pidPath, 'utf-8'), 10);
    process.kill(pid, 'SIGTERM');
    logger.info({ pid }, 'Sent SIGTERM to proxy process');
    await fs.promises.unlink(pidPath);
  } catch {
    logger.warn('No running proxy found (or PID file missing)');
  }
}
