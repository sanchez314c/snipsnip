#!/usr/bin/env node

/**
 * snipsnip — Claude Code Context Pruner
 *
 * Real-time context window optimizer that intercepts Claude Code API calls
 * and intelligently prunes conversation history to extend effective context length.
 */

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { Command } from 'commander';
import chalk from 'chalk';
import { startProxy, stopProxy } from './proxy/server.js';
import { loadConfig } from './config/loader.js';
import { installHook, uninstallHook } from './janitor/hook-handler.js';
import { createLogger } from './utils/logger.js';
import type { AggregateStats } from './dashboard/types.js';

const logger = createLogger('cli');

const program = new Command();

program
  .name('snipsnip')
  .description('Real-time context window optimizer for Claude Code')
  .version('0.1.0');

program
  .command('start')
  .description('Start the pruning proxy server')
  .option('-p, --port <port>', 'Proxy port', '7847')
  .option('-c, --config <path>', 'Config file path')
  .option('--aggressiveness <level>', 'Pruning aggressiveness: gentle, moderate, aggressive, extreme', 'moderate')
  .option('--token-budget <tokens>', 'Target token budget', '180000')
  .option('--dry-run', 'Log what would be pruned without modifying requests', false)
  .action(async (opts: {
    port?: string;
    config?: string;
    aggressiveness?: string;
    tokenBudget?: string;
    dryRun?: boolean;
  }) => {
    const config = await loadConfig(opts.config);

    if (opts.port) {
      const port = parseInt(opts.port, 10);
      if (!Number.isNaN(port) && port >= 1024 && port <= 65535) {
        config.proxy.port = port;
      } else {
        logger.warn({ value: opts.port }, 'Invalid --port value — using config/default');
      }
    }
    if (opts.aggressiveness) {
      const valid = ['gentle', 'moderate', 'aggressive', 'extreme'];
      if (valid.includes(opts.aggressiveness)) {
        config.pruning.aggressiveness = opts.aggressiveness as typeof config.pruning.aggressiveness;
      } else {
        logger.warn({ value: opts.aggressiveness }, 'Invalid --aggressiveness value — using config/default');
      }
    }
    if (opts.tokenBudget) {
      const budget = parseInt(opts.tokenBudget, 10);
      if (!Number.isNaN(budget) && budget > 0) {
        config.pruning.tokenBudget = budget;
      } else {
        logger.warn({ value: opts.tokenBudget }, 'Invalid --token-budget value — using config/default');
      }
    }

    logger.info({ port: config.proxy.port }, 'Starting snipsnip proxy');
    await startProxy(config, opts.dryRun ?? false);
  });

program
  .command('stop')
  .description('Stop the running proxy server')
  .action(async () => {
    await stopProxy();
  });

program
  .command('install-hook')
  .description('Install the session janitor PostToolUse hook into Claude Code')
  .action(async () => {
    await installHook();
    logger.info('Session janitor hook installed');
  });

program
  .command('uninstall-hook')
  .description('Remove the session janitor hook from Claude Code')
  .action(async () => {
    await uninstallHook();
    logger.info('Session janitor hook removed');
  });

program
  .command('stats')
  .description('Show pruning statistics from recent sessions')
  .action(async () => {
    const snapshotPath = path.join(os.homedir(), '.config', 'snipsnip', 'stats-aggregate.json');

    if (!fs.existsSync(snapshotPath)) {
      console.log(chalk.yellow('No stats data found. Start the proxy and make some requests first.'));
      return;
    }

    try {
      const raw = await fs.promises.readFile(snapshotPath, 'utf-8');
      const stats: AggregateStats = JSON.parse(raw);
      const lt = stats.lifetime;

      const fmtNum = (n: number): string => {
        if (n >= 1e6) return (n / 1e6).toFixed(1) + 'M';
        if (n >= 1e3) return (n / 1e3).toFixed(1) + 'K';
        return n.toLocaleString();
      };
      const fmtCost = (n: number): string => {
        if (n >= 100) return '$' + n.toFixed(0);
        if (n >= 1) return '$' + n.toFixed(2);
        return '$' + n.toFixed(4);
      };

      console.log('');
      console.log(chalk.bold.hex('#6c63ff')('  SNIPSNIP STATISTICS'));
      console.log(chalk.dim('  ─'.repeat(24)));
      console.log('');
      console.log(`  ${chalk.dim('Total Requests:')}    ${chalk.bold(fmtNum(lt.totalRequests))}`);
      console.log(`  ${chalk.dim('Pruned / Skipped:')}  ${chalk.green(String(lt.totalPruned))} / ${chalk.yellow(String(lt.totalSkipped))}`);
      console.log(`  ${chalk.dim('Tokens Saved:')}      ${chalk.bold.hex('#00d4aa')(fmtNum(lt.totalTokensSaved))}`);
      console.log(`  ${chalk.dim('Cost Saved:')}        ${chalk.bold.hex('#00d4aa')(fmtCost(lt.totalCostSaved))}`);

      const avgPct = lt.totalTokensBefore > 0
        ? ((lt.totalTokensSaved / lt.totalTokensBefore) * 100) : 0;
      console.log(`  ${chalk.dim('Avg Reduction:')}     ${chalk.bold(avgPct.toFixed(1) + '%')}`);
      console.log('');

      // Model breakdown
      const models = Object.entries(stats.byModel);
      if (models.length > 0) {
        console.log(chalk.dim('  Model Breakdown:'));
        for (const [model, m] of models) {
          const shortName = model.replace('claude-', '').replace(/-\d{8}$/, '');
          console.log(`    ${chalk.hex('#6c63ff')(shortName)}  ${m.requests} reqs  ${fmtNum(m.tokensSaved)} tokens  ${fmtCost(m.costSaved)}`);
        }
        console.log('');
      }

      // Stage breakdown
      const stages = Object.entries(stats.byStage).sort((a, b) => b[1].totalTokensSaved - a[1].totalTokensSaved);
      if (stages.length > 0) {
        console.log(chalk.dim('  Top Stages:'));
        for (const [name, s] of stages.slice(0, 5)) {
          console.log(`    ${chalk.dim(name)}  ${fmtNum(s.totalTokensSaved)} tokens  ${s.invocations} runs`);
        }
        console.log('');
      }

      if (lt.firstEventAt) {
        console.log(chalk.dim(`  Active since: ${new Date(lt.firstEventAt).toLocaleDateString()}`));
        if (lt.lastEventAt) {
          console.log(chalk.dim(`  Last event:   ${new Date(lt.lastEventAt).toLocaleString()}`));
        }
      }
      console.log('');
    } catch (err) {
      logger.error({ err }, 'Failed to read stats');
    }
  });

program.parse();
