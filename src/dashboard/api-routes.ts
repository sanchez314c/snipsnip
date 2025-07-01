/**
 * Dashboard API Routes
 *
 * Handles all dashboard-related HTTP routes:
 *   GET /dashboard       — HTML dashboard page
 *   GET /api/stats       — JSON aggregate snapshot
 *   GET /api/stats/stream — SSE real-time event stream
 *   GET /api/health      — Health + uptime check
 */

import type http from 'node:http';
import type { StatsStore } from './stats-store.js';
import type { SSEEmitter } from './sse-emitter.js';
import { getDashboardHTML } from './dashboard-html.js';

const startTime = Date.now();

/**
 * Try to handle a dashboard/API request.
 * Returns true if the request was handled, false if it should be passed to the proxy.
 */
export function handleDashboardRequest(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  store: StatsStore,
  emitter: SSEEmitter,
): boolean {
  const method = req.method ?? 'GET';
  const urlPath = (req.url ?? '/').split('?')[0];

  if (method !== 'GET') return false;

  switch (urlPath) {
    case '/dashboard': {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(getDashboardHTML());
      return true;
    }

    case '/api/stats': {
      const stats = store.getStats();
      // Restrict to localhost only — stats include session IDs and token counts
      res.writeHead(200, {
        'Content-Type': 'application/json',
        'Access-Control-Allow-Origin': 'http://localhost',
        'Cache-Control': 'no-store',
      });
      res.end(JSON.stringify(stats));
      return true;
    }

    case '/api/stats/stream': {
      // Subscribe to SSE
      emitter.subscribe(res);
      // Send initial state
      emitter.sendTo(res, 'init', store.getStats());
      return true;
    }

    case '/api/health': {
      const uptimeMs = Date.now() - startTime;
      res.writeHead(200, {
        'Content-Type': 'application/json',
        'Access-Control-Allow-Origin': 'http://localhost',
      });
      res.end(JSON.stringify({
        status: 'ok',
        uptimeMs,
        uptimeHuman: formatUptime(uptimeMs),
        sseClients: emitter.clientCount,
        stats: {
          totalRequests: store.getStats().lifetime.totalRequests,
          totalTokensSaved: store.getStats().lifetime.totalTokensSaved,
        },
      }));
      return true;
    }

    default:
      return false;
  }
}

function formatUptime(ms: number): string {
  const seconds = Math.floor(ms / 1000);
  const minutes = Math.floor(seconds / 60);
  const hours = Math.floor(minutes / 60);
  const days = Math.floor(hours / 24);

  if (days > 0) return `${days}d ${hours % 24}h ${minutes % 60}m`;
  if (hours > 0) return `${hours}h ${minutes % 60}m`;
  if (minutes > 0) return `${minutes}m ${seconds % 60}s`;
  return `${seconds}s`;
}
