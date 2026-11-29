import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtemp, rm, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createCodexConnector } from '../src/connectors/codexConnector.js';
import { canAgentRun } from '../src/orchestrator/router.js';
import { validatePlan } from '../src/orchestrator/chatOrchestrator.js';
import { createRun, startRun } from '../src/orchestrator/orchestrator.js';
import { runProcess } from '../src/connectors/processRunner.js';

describe('Segunda cuenta de Codex (codex-2 via CODEX_HOME)', () => {
  let root;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'omni-codex2-'));
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it('pasa CODEX_HOME en env y exige login status en isAvailable cuando codexHome está definido', async () => {
    const calls = [];
    const fakeRunner = async (opts) => {
      calls.push(opts);
      if (opts.args[0] === '--version') return { code: 0, stdout: 'codex-cli 0.172.0', stderr: '' };
      if (opts.args[0] === 'login') return { code: 0, stdout: 'Not logged in', stderr: '' };
      return { code: 0, stdout: '{"text":"ok"}', stderr: '' };
    };

    const connector = createCodexConnector({ runner: fakeRunner, codexHome: '/tmp/codex-home-2' });
    const avail = await connector.isAvailable();
    expect(avail.available).toBe(false);
    expect(calls[0].env).toEqual({ CODEX_HOME: '/tmp/codex-home-2' });
    expect(calls[1].args).toEqual(['login', 'status']);
    expect(calls[1].env).toEqual({ CODEX_HOME: '/tmp/codex-home-2' });

    await connector.run('implementa algo', { workspace: '/tmp/ws', sandbox: 'workspace-write' });
    expect(calls[2].env).toEqual({ CODEX_HOME: '/tmp/codex-home-2' });
  });

  it('respeta permisos de AGENT_REGISTRY y esquema de plan para codex-2', () => {
    expect(canAgentRun('codex-2', 'code-write', 'workspace-write')).toBe(true);
    expect(canAgentRun('codex-2', 'fix', 'workspace-write')).toBe(true);
    expect(canAgentRun('codex-2', 'review', 'read-only')).toBe(false);

    const valid = validatePlan({
      goal: 'Usar cuenta 2',
      steps: [
        { id: 's1', agent: 'antigravity', role: 'plan', task: 'Planear', depends_on: [] },
        { id: 's2', agent: 'codex-2', role: 'implement', task: 'Implementar', depends_on: ['s1'] },
        { id: 's3', agent: 'local-verifier', role: 'verify', task: 'Verificar', depends_on: ['s2'] },
      ],
      acceptance: 'test',
    });
    expect(valid?.steps[1].agent).toBe('codex-2');

    const invalidRole = validatePlan({
      goal: 'Rol inválido',
      steps: [
        { id: 's1', agent: 'codex-2', role: 'plan', task: 'Planear', depends_on: [] },
      ],
      acceptance: 'test',
    });
    expect(invalidRole).toBeNull();
  });

  it('enruta pasos codex-2 al conector codex2 compartiendo el contexto de s1 sin llamar a codex', async () => {
    let codex1Called = false;
    const codex2Prompts = [];

    const antigravity = {
      async run() {
        return { ok: true, untrustedResponse: 'CONTEXTO_COMPARTIDO_S1: crear password.js' };
      },
    };
    const codex = {
      async run() {
        codex1Called = true;
        return { ok: true, output: 'no debería llamarse' };
      },
    };
    const codex2 = {
      async run(prompt, ctx) {
        codex2Prompts.push(prompt);
        await writeFile(
          join(ctx.workspace, 'password.js'),
          `export function validatePassword(p) { return typeof p === 'string' && p.length >= 8 && /[A-Z]/.test(p) && /[a-z]/.test(p) && /[0-9]/.test(p); }\n`,
        );
        return { ok: true, output: 'implementado con cuenta 2', usage: { totalTokens: 1200 } };
      },
    };
    const runner = async (opts) => {
      if (opts?.command === 'git') return runProcess(opts);
      return { code: 0, stdout: '4 passed', stderr: '' };
    };

    const plan = {
      goal: 'Implementar con cuenta 2',
      steps: [
        { id: 's1', agent: 'antigravity', role: 'plan', task: 'Planear', depends_on: [] },
        { id: 's2', agent: 'codex-2', role: 'implement', task: 'Implementar', depends_on: ['s1'] },
        { id: 's3', agent: 'local-verifier', role: 'verify', task: 'Verificar', depends_on: ['s2'] },
      ],
      acceptance: 'test',
    };

    const run = createRun('Probar codex-2', 'codex', { type: 'template' }, {}, [], { executionPlan: plan });
    await startRun(run, root, { codex, codex2, antigravity, runner });

    expect(run.status).toBe('completed');
    expect(codex1Called).toBe(false);
    expect(codex2Prompts).toHaveLength(1);
    expect(codex2Prompts[0]).toContain('CONTEXTO_COMPARTIDO_S1');

    const s2Json = JSON.parse(await readFile(join(root, run.id, 'steps', 's2.json'), 'utf8'));
    expect(s2Json).toMatchObject({ id: 's2', agent: 'codex-2', status: 'completed', files: ['password.js'] });
  });
});
