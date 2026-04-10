import { describe, it, expect } from 'vitest';
import { AppConfigSchema, AggressivenessSchema } from '../src/config/schema.js';

describe('AggressivenessSchema', () => {
  it('accepts valid levels', () => {
    expect(AggressivenessSchema.parse('gentle')).toBe('gentle');
    expect(AggressivenessSchema.parse('moderate')).toBe('moderate');
    expect(AggressivenessSchema.parse('aggressive')).toBe('aggressive');
    expect(AggressivenessSchema.parse('extreme')).toBe('extreme');
  });

  it('rejects invalid levels', () => {
    expect(() => AggressivenessSchema.parse('mild')).toThrow();
    expect(() => AggressivenessSchema.parse('')).toThrow();
    expect(() => AggressivenessSchema.parse(5)).toThrow();
  });
});

describe('AppConfigSchema', () => {
  it('accepts empty object and applies all defaults', () => {
    const config = AppConfigSchema.parse({});
    expect(config.proxy.port).toBe(7847);
    expect(config.proxy.upstream).toBe('https://api.anthropic.com');
    expect(config.proxy.enabled).toBe(true);
    expect(config.pruning.strategy).toBe('heuristic');
    expect(config.pruning.aggressiveness).toBe('moderate');
    expect(config.pruning.tokenBudget).toBe(180000);
    expect(config.pruning.protectedTurns).toBe(5);
    expect(config.pruning.preserveSystemMessages).toBe(true);
    expect(config.janitor.enabled).toBe(false);
    expect(config.logging.level).toBe('info');
    expect(config.dashboard.enabled).toBe(true);
  });

  it('accepts partial overrides', () => {
    const config = AppConfigSchema.parse({
      proxy: { port: 9000 },
      pruning: { aggressiveness: 'aggressive', tokenBudget: 100000 },
    });
    expect(config.proxy.port).toBe(9000);
    expect(config.proxy.upstream).toBe('https://api.anthropic.com'); // default preserved
    expect(config.pruning.aggressiveness).toBe('aggressive');
    expect(config.pruning.tokenBudget).toBe(100000);
  });

  it('rejects port out of range', () => {
    expect(() => AppConfigSchema.parse({ proxy: { port: 80 } })).toThrow();
    expect(() => AppConfigSchema.parse({ proxy: { port: 70000 } })).toThrow();
  });

  it('rejects negative token budget', () => {
    expect(() => AppConfigSchema.parse({ pruning: { tokenBudget: -1 } })).toThrow();
  });

  it('rejects token budget below minimum', () => {
    expect(() => AppConfigSchema.parse({ pruning: { tokenBudget: 100 } })).toThrow();
  });

  it('validates stage config defaults', () => {
    const config = AppConfigSchema.parse({});
    const stages = config.pruning.stages;
    expect(stages.fileReads.enabled).toBe(true);
    expect(stages.fileReads.keepLines).toBe(20);
    expect(stages.bashOutput.enabled).toBe(true);
    expect(stages.bashOutput.keepLastLines).toBe(10);
    expect(stages.failedTools.enabled).toBe(true);
    expect(stages.failedTools.graceWindow).toBe(5);
    expect(stages.duplicateReads.enabled).toBe(true);
    expect(stages.subAgentOutputs.maxOutputLength).toBe(2000);
  });

  it('accepts full valid config', () => {
    const config = AppConfigSchema.parse({
      proxy: { port: 8080, upstream: 'https://custom-api.example.com', enabled: false },
      pruning: {
        strategy: 'heuristic',
        aggressiveness: 'extreme',
        tokenBudget: 200000,
        protectedTurns: 10,
        preserveSystemMessages: false,
        stages: {
          fileReads: { enabled: false, keepLines: 5, keepLastLines: 3 },
          bashOutput: { enabled: true, keepLastLines: 5, keepErrorLines: false },
        },
        ollama: { enabled: true, model: 'phi3:mini', endpoint: 'http://localhost:11434' },
      },
      janitor: { enabled: true, atomicWrites: false },
      logging: { level: 'debug' },
      dashboard: { enabled: false },
    });
    expect(config.proxy.port).toBe(8080);
    expect(config.proxy.enabled).toBe(false);
    expect(config.pruning.stages.fileReads.enabled).toBe(false);
    expect(config.pruning.ollama.enabled).toBe(true);
  });
});
