/**
 * SSE Emitter
 *
 * Manages Server-Sent Events connections for real-time dashboard updates.
 * Handles subscribe/unsubscribe/cleanup on disconnect.
 */

import type http from 'node:http';
import { createLogger } from '../utils/logger.js';

const logger = createLogger('sse');

export class SSEEmitter {
  private clients: Set<http.ServerResponse> = new Set();

  /** Add a new SSE client connection */
  subscribe(res: http.ServerResponse): void {
    // SSE headers — restrict to localhost to prevent cross-origin data leakage
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive',
      'Access-Control-Allow-Origin': 'http://localhost',
      'X-Content-Type-Options': 'nosniff',
    });

    // Send initial keepalive
    res.write(':connected\n\n');

    this.clients.add(res);
    logger.debug({ clients: this.clients.size }, 'SSE client connected');

    // Cleanup on disconnect
    res.on('close', () => {
      this.clients.delete(res);
      logger.debug({ clients: this.clients.size }, 'SSE client disconnected');
    });
  }

  /** Send an event to a single client */
  sendTo(res: http.ServerResponse, event: string, data: unknown): void {
    const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
    try {
      res.write(payload);
    } catch {
      // Client disconnected mid-write — remove from set
      this.clients.delete(res);
    }
  }

  /** Broadcast an event to all connected clients */
  broadcast(event: string, data: unknown): void {
    const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;

    for (const client of this.clients) {
      try {
        client.write(payload);
      } catch {
        this.clients.delete(client);
      }
    }
  }

  /** Number of connected clients */
  get clientCount(): number {
    return this.clients.size;
  }
}
