/**
 * Hook Handler
 *
 * Manages the PostToolUse hook integration with Claude Code.
 * Installs/uninstalls the hook script and handles incoming
 * hook events from stdin.
 */

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { createLogger } from '../utils/logger.js';

const logger = createLogger('janitor');

const __esmDirname = import.meta.dirname ?? path.dirname(fileURLToPath(import.meta.url));

const CLAUDE_SETTINGS_PATH = path.join(os.homedir(), '.claude', 'settings.json');
const HOOK_SCRIPT_PATH = path.join(os.homedir(), '.claude', 'hooks', 'snipsnip-janitor.sh');
const HOOK_SOURCE = path.join(__esmDirname, '..', '..', 'hooks', 'snipsnip-janitor.sh');

export interface HookEvent {
  session_id: string;
  trigger: string;
  cwd: string;
  transcript_path: string;
  tool_name: string;
  tool_input: Record<string, unknown>;
}

/**
 * Install the snipsnip janitor hook into Claude Code settings.
 */
export async function installHook(): Promise<void> {
  // Verify hook source exists before touching anything
  try {
    await fs.promises.access(HOOK_SOURCE, fs.constants.R_OK);
  } catch {
    throw new Error(`Hook source script not found at: ${HOOK_SOURCE}`);
  }

  // Read current settings
  let settings: Record<string, unknown> = {};
  try {
    const content = await fs.promises.readFile(CLAUDE_SETTINGS_PATH, 'utf-8');
    settings = JSON.parse(content) as Record<string, unknown>;
  } catch (err: unknown) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') {
      logger.warn({ err }, 'Failed to read existing settings.json — creating fresh');
    }
  }

  // Back up existing settings before mutating
  try {
    await fs.promises.writeFile(
      CLAUDE_SETTINGS_PATH + '.snipsnip-pre-install.bak',
      JSON.stringify(settings, null, 2),
    );
  } catch {
    // Backup failure is non-fatal — log and continue
    logger.debug('Could not write settings backup (non-fatal)');
  }

  // Ensure hooks structure exists
  if (!settings.hooks) settings.hooks = {};
  const hooks = settings.hooks as Record<string, unknown>;

  // Add PostToolUse hooks for high-token tools
  const toolsToHook = ['Read', 'Bash', 'Grep', 'Glob', 'Task'];

  for (const tool of toolsToHook) {
    const hookKey = `PostToolUse.${tool}`;
    if (!hooks[hookKey]) hooks[hookKey] = {};
    const toolHook = hooks[hookKey] as Record<string, unknown>;

    if (!toolHook.command) {
      toolHook.command = HOOK_SCRIPT_PATH;
    }
  }

  // Copy hook script
  await fs.promises.mkdir(path.dirname(HOOK_SCRIPT_PATH), { recursive: true });
  await fs.promises.copyFile(HOOK_SOURCE, HOOK_SCRIPT_PATH);
  await fs.promises.chmod(HOOK_SCRIPT_PATH, 0o755);

  // Write updated settings atomically via temp+rename
  const settingsTmp = CLAUDE_SETTINGS_PATH + '.snipsnip.tmp';
  await fs.promises.writeFile(settingsTmp, JSON.stringify(settings, null, 2));
  await fs.promises.rename(settingsTmp, CLAUDE_SETTINGS_PATH);

  logger.info({ hookPath: HOOK_SCRIPT_PATH }, 'Hook installed');
}

/**
 * Remove the snipsnip janitor hook from Claude Code settings.
 */
export async function uninstallHook(): Promise<void> {
  try {
    const content = await fs.promises.readFile(CLAUDE_SETTINGS_PATH, 'utf-8');
    const settings = JSON.parse(content) as Record<string, unknown>;
    const hooks = settings.hooks as Record<string, unknown> | undefined;

    if (hooks) {
      const toolsToRemove = ['Read', 'Bash', 'Grep', 'Glob', 'Task'];
      for (const tool of toolsToRemove) {
        delete hooks[`PostToolUse.${tool}`];
      }
    }

    // Write atomically via temp+rename
    const settingsTmp = CLAUDE_SETTINGS_PATH + '.snipsnip.tmp';
    await fs.promises.writeFile(settingsTmp, JSON.stringify(settings, null, 2));
    await fs.promises.rename(settingsTmp, CLAUDE_SETTINGS_PATH);

    // Remove hook script
    try {
      await fs.promises.unlink(HOOK_SCRIPT_PATH);
    } catch (err: unknown) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
      // Already removed — not an error
    }

    logger.info('Hook uninstalled');
  } catch (err) {
    logger.error({ err }, 'Failed to uninstall hook');
  }
}

/**
 * Process a hook event received via stdin.
 * This is called by the hook script.
 *
 * NOTE: Session-file janitor mode (direct JSONL pruning) is not yet fully implemented.
 * The proxy mode (ANTHROPIC_BASE_URL intercept) is the production path.
 * This function validates the event and logs it; full implementation tracked in ROADMAP.md.
 */
export async function processHookEvent(event: HookEvent): Promise<void> {
  // Validate required fields
  if (!event.session_id || typeof event.session_id !== 'string') {
    logger.warn({ event }, 'Hook event missing session_id — skipping');
    return;
  }
  if (!event.transcript_path || typeof event.transcript_path !== 'string') {
    logger.warn({ event }, 'Hook event missing transcript_path — skipping');
    return;
  }

  logger.info({ tool: event.tool_name, session: event.session_id }, 'Hook event received (janitor mode not yet active)');
  logger.debug({ event }, 'Hook event details');
}
