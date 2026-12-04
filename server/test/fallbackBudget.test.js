import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { recordProviderUsage } from '../src/metrics/usageTracker.js';
import { createRun, startRun } from '../src/orchestrator/orchestrator.js';
import { runProcess } from '../src/connectors/processRunner.js';

describe('topes de tokens informativos: el respaldo sigue y deja aviso', () => {
  let root;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'omni-fallback-budget-'));
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it('usa Codex como respaldo aunque esté en tope de tokens, con aviso informativo', async () => {
    let codexCalls = 0;
    // Antigravity responde vacío sin cambios: el ejecutor intentaría el respaldo.
    const antigravity = {
      async run() {
        return { ok: true, status: 'SUCCESS', output: '', untrustedResponse: '' };
      },
    };
    const codex = {
      async run() {
        codexCalls += 1;
        return { ok: true, output: 'hecho' };
      },
    };
    const runner = async (opts) => {
      if (opts?.command === 'git') return runProcess(opts);
      return { code: 0, stdout: 'ok', stderr: '' };
    };
    const plan = {
      goal: 'Probar respaldo con tope',
      steps: [
        { id: 's1', role: 'implement', agent: 'antigravity', model: null, title: 'Implementar', prompt: 'Cambia README.md.', depends_on: [] },
        { id: 's2', role: 'verify', agent: 'local-verifier', model: null, title: 'Verificar', prompt: 'test', depends_on: ['s1'] },
      ],
      acceptance: 'test',
    };

    const run = createRun('Probar respaldo con tope', 'codex', { type: 'template' }, { codex: 1000, antigravity: 5000 }, [], { executionPlan: plan });
    recordProviderUsage(run.usage, 'codex', 1000); // Codex ya llegó a 100% del tope
    await startRun(run, root, { codex, antigravity, runner });

    expect(codexCalls).toBe(1);
    expect(run.events.some(e => e.type === 'budget.warning' && e.reason === 'budget_tokens_warning')).toBe(true);
  });

  it('codex-2 escribe aunque codex esté en tope, con aviso informativo', async () => {
    let codex2Calls = 0;
    const codex2 = {
      async run() {
        codex2Calls += 1;
        return { ok: true, output: 'hecho' };
      },
    };
    const runner = async (opts) => {
      if (opts?.command === 'git') return runProcess(opts);
      return { code: 0, stdout: 'ok', stderr: '' };
    };
    const plan = {
      goal: 'Probar codex-2 con tope',
      steps: [
        { id: 's1', role: 'implement', agent: 'codex-2', model: null, title: 'Implementar', prompt: 'Cambia README.md.', depends_on: [] },
        { id: 's2', role: 'verify', agent: 'local-verifier', model: null, title: 'Verificar', prompt: 'test', depends_on: ['s1'] },
      ],
      acceptance: 'test',
    };

    const run = createRun('Probar codex-2 con tope', 'codex', { type: 'template' }, { codex: 1000 }, [], { executionPlan: plan });
    recordProviderUsage(run.usage, 'codex', 1000);
    await startRun(run, root, { codex: { async run() { return { ok: true, output: 'x' }; } }, codex2, antigravityValidated: false, runner });

    expect(codex2Calls).toBe(1);
    expect(run.events.some(e => e.type === 'budget.warning' && e.reason === 'budget_tokens_warning')).toBe(true);
  });
});
