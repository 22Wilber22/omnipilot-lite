import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { recordProviderUsage } from '../src/metrics/usageTracker.js';
import { createRun, startRun } from '../src/orchestrator/orchestrator.js';
import { runProcess } from '../src/connectors/processRunner.js';

describe('respaldo de agentes respeta el tope de tokens', () => {
  let root;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'omni-fallback-budget-'));
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it('no usa Codex como respaldo cuando ya está en tope de tokens', async () => {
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

    expect(codexCalls).toBe(0);
    expect(run.status).toBe('failed');
    const s1Json = JSON.parse(await readFile(join(root, run.id, 'steps', 's1.json'), 'utf8'));
    expect(s1Json.status).toBe('failed');
  });

  it('codex-2 no escribe cuando codex comparte el tope de tokens en 100%', async () => {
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

    expect(codex2Calls).toBe(0);
    expect(run.status).toBe('failed');
  });
});
