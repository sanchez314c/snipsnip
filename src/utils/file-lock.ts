/**
 * File Locking
 *
 * flock-compatible file locking for safe concurrent access
 * to session JSONL files. Respects Claude Code's existing
 * lock mechanism.
 */

import fs from 'node:fs';

/** Max age for a lock file to be considered stale (ms) */
const STALE_LOCK_AGE_MS = 30_000;

/**
 * Attempt to acquire an exclusive lock on a file.
 * Returns a release function, or null if the lock couldn't be acquired.
 *
 * Uses file mtime for stale detection instead of PID signalling to avoid
 * TOCTOU races where the lock file disappears between read and unlink.
 */
export async function acquireLock(lockPath: string, timeoutMs: number = 5000): Promise<(() => void) | null> {
  const start = Date.now();

  while (Date.now() - start < timeoutMs) {
    try {
      // O_EXCL ensures atomic creation (fails if file exists)
      const fd = fs.openSync(lockPath, fs.constants.O_CREAT | fs.constants.O_EXCL | fs.constants.O_WRONLY);
      fs.writeSync(fd, process.pid.toString());
      fs.closeSync(fd);

      return () => {
        try {
          fs.unlinkSync(lockPath);
        } catch {
          // Lock file already removed — not an error
        }
      };
    } catch (err: unknown) {
      if ((err as NodeJS.ErrnoException).code === 'EEXIST') {
        // Check if the existing lock is stale using mtime (avoids TOCTOU)
        try {
          const stat = fs.statSync(lockPath);
          const ageMs = Date.now() - stat.mtimeMs;
          if (ageMs > STALE_LOCK_AGE_MS) {
            // Lock is older than stale threshold — attempt removal
            // Use unlink + ignore ENOENT to handle concurrent removals safely
            try {
              fs.unlinkSync(lockPath);
            } catch (unlinkErr: unknown) {
              if ((unlinkErr as NodeJS.ErrnoException).code !== 'ENOENT') {
                throw unlinkErr;
              }
            }
            continue; // Retry acquisition immediately
          }
        } catch (statErr: unknown) {
          // Lock file disappeared between EEXIST and stat — retry
          if ((statErr as NodeJS.ErrnoException).code === 'ENOENT') {
            continue;
          }
        }

        // Lock is held and fresh — wait with small jitter before retry
        const jitter = Math.floor(Math.random() * 20);
        await new Promise(resolve => setTimeout(resolve, 80 + jitter));
        continue;
      }
      throw err;
    }
  }

  return null; // Timeout
}
