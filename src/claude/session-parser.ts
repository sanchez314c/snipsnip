/**
 * Session Parser
 *
 * Reads and writes Claude Code session JSONL files.
 * Each line is a complete JSON object representing a session entry.
 */

import fs from 'node:fs';
import path from 'node:path';
import { createLogger } from '../utils/logger.js';
import { acquireLock } from '../utils/file-lock.js';
import type { SessionEntry, Message } from './message-types.js';

const logger = createLogger('session-parser');

/**
 * Parse a session JSONL file into an array of entries.
 * Throws on file-system errors (e.g., EACCES); skips malformed lines with a warning.
 */
export async function parseSession(sessionPath: string): Promise<SessionEntry[]> {
  let content: string;
  try {
    content = await fs.promises.readFile(sessionPath, 'utf-8');
  } catch (err: unknown) {
    logger.error({ err, path: sessionPath }, 'Failed to read session file');
    throw err;
  }

  const lines = content.split('\n').filter(l => l.trim());
  const entries: SessionEntry[] = [];

  for (let i = 0; i < lines.length; i++) {
    try {
      entries.push(JSON.parse(lines[i]) as SessionEntry);
    } catch (err) {
      logger.warn({ line: i + 1, err }, 'Failed to parse JSONL line — skipping');
    }
  }

  return entries;
}

/**
 * Extract the messages array from session entries.
 * This reconstructs the messages array as it would appear
 * in an API request.
 */
export function extractMessages(entries: SessionEntry[]): Message[] {
  return entries
    .filter(e => e.type === 'user' || e.type === 'assistant')
    .map(e => e.message)
    .filter((m): m is Message => m !== null && m !== undefined);
}

/**
 * Write session entries back to a JSONL file atomically with file locking.
 * Acquires an exclusive lock, writes to a .tmp file, then renames.
 * Returns true on success, false if the lock could not be acquired.
 */
export async function writeSession(sessionPath: string, entries: SessionEntry[]): Promise<boolean> {
  const tmpPath = sessionPath + '.snipsnip.tmp';
  const lockPath = sessionPath + '.snipsnip.lock';

  const releaseLock = await acquireLock(lockPath, 5000);
  if (!releaseLock) {
    logger.warn({ path: sessionPath }, 'Could not acquire lock for session write — skipping');
    return false;
  }

  try {
    const content = entries.map(e => JSON.stringify(e)).join('\n') + '\n';
    await fs.promises.writeFile(tmpPath, content, 'utf-8');
    await fs.promises.rename(tmpPath, sessionPath);
    logger.debug({ path: sessionPath, entries: entries.length }, 'Session file written');
    return true;
  } catch (err) {
    logger.error({ err, path: sessionPath }, 'Failed to write session file');
    // Clean up temp file
    try { await fs.promises.unlink(tmpPath); } catch { /* ignore */ }
    return false;
  } finally {
    releaseLock();
  }
}

/**
 * Get the active session file path for the current project.
 * Scans the sessions-index.json for the most recent session.
 */
export async function findActiveSession(projectDir: string): Promise<string | null> {
  const indexPath = path.join(projectDir, 'sessions-index.json');

  try {
    const content = await fs.promises.readFile(indexPath, 'utf-8');
    const index = JSON.parse(content) as {
      entries: Array<{ sessionId: string; fullPath: string; modified: string }>;
    };

    if (!index.entries || index.entries.length === 0) return null;

    // Sort by modified date, newest first
    const sorted = [...index.entries].sort(
      (a, b) => new Date(b.modified).getTime() - new Date(a.modified).getTime()
    );

    return sorted[0].fullPath;
  } catch {
    return null;
  }
}
