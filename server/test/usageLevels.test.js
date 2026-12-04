import { describe, it, expect } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { usageLevelToEffort, stepTimeoutForLevel, MAXIMO_STEP_TIMEOUT_MS } from '../src/orchestrator/usageLevels.js';
import { createSettingsStore } from '../src/memory/settingsStore.js';

describe('niveles de uso por IA', () => {
  it('traduce cada nivel a un esfuerzo del CLI', () => {
    expect(usageLevelToEffort('minimo')).toBe('low');
    expect(usageLevelToEffort('bajo')).toBe('low');
    expect(usageLevelToEffort('medio')).toBe('medium');
    expect(usageLevelToEffort('alto')).toBe('high');
    expect(usageLevelToEffort('maximo')).toBe('max');
    expect(usageLevelToEffort('inventado')).toBeNull();
  });

  it('cambiar una IA no borra el nivel de las otras', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'omni-usage-'));
    try {
      const store = createSettingsStore(join(dir, 'settings.json'));
      const first = await store.get();
      expect(first.usageLevels).toEqual({ codex: 'medio', antigravity: 'bajo', claude: 'bajo' });
      await store.update({ usageLevels: { claude: 'alto' } });
      const after = await store.get();
      expect(after.usageLevels).toEqual({ codex: 'medio', antigravity: 'bajo', claude: 'alto' });
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

import { buildCodexArgs } from '../src/connectors/codexConnector.js';
describe('esfuerzo en Codex', () => {
  it('pasa model_reasoning_effort solo con valores válidos', () => {
    const args = buildCodexArgs({ workspace: '/tmp/x', prompt: 'hola', effort: 'medium' });
    expect(args).toContain('model_reasoning_effort=medium');
    expect(buildCodexArgs({ workspace: '/tmp/x', prompt: 'hola', effort: 'max' })).not.toContain('model_reasoning_effort=max');
    expect(buildCodexArgs({ workspace: '/tmp/x', prompt: 'hola' }).join(' ')).not.toContain('model_reasoning_effort');
  });
});


it('Máximo sube el timeout de paso; los demás niveles conservan el base', () => {
  const base = 120000;
  expect(stepTimeoutForLevel('maximo', base)).toBe(MAXIMO_STEP_TIMEOUT_MS);
  expect(stepTimeoutForLevel('alto', base)).toBe(base);
  expect(stepTimeoutForLevel('minimo', base)).toBe(base);
  expect(stepTimeoutForLevel(undefined, base)).toBe(base);
});
