/**
 * Atomic File Writer
 *
 * Safely writes modified session data back to JSONL files
 * using write-to-temp + atomic rename pattern.
 */

import fs from 'node:fs';
import { acquireLock } from '../utils/file-lock.js';
import { createLogger } from '../utils/logger.js';

const logger = createLogger('file-writer');

/**
 * Atomically write content to a file with optional locking.
 *
 * @param targetPath - The file to write to
 * @param content - The content to write
 * @param useLock - Whether to acquire a lock first
 */
export async function atomicWrite(
  targetPath: string,
  content: string,
  useLock: boolean = true,
): Promise<boolean> {
  const tmpPath = targetPath + '.snipsnip.tmp';
  const lockPath = targetPath + '.snipsnip.lock';

  let releaseLock: (() => void) | null = null;

  try {
    // Acquire lock if requested
    if (useLock) {
      releaseLock = await acquireLock(lockPath, 5000);
      if (!releaseLock) {
        logger.warn({ path: targetPath }, 'Could not acquire lock, skipping write');
        return false;
      }
    }

    // Write to temp file
    await fs.promises.writeFile(tmpPath, content, 'utf-8');

    // Atomic rename
    await fs.promises.rename(tmpPath, targetPath);

    logger.debug({ path: targetPath }, 'Atomic write complete');
    return true;
  } catch (err) {
    logger.error({ err, path: targetPath }, 'Atomic write failed');

    // Clean up temp file on failure
    try {
      await fs.promises.unlink(tmpPath);
    } catch {
      // Temp file may not exist
    }

    return false;
  } finally {
    releaseLock?.();
  }
}
