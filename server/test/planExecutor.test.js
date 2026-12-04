import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdir, mkdtemp, rm, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRun, startRun, cancelRun } from '../src/orchestrator/orchestrator.js';
import { executePlan, isTrivialChange, selectWriter, topologicalSortSteps } from '../src/orchestrator/planExecutor.js';
import { runProcess } from '../src/connectors/processRunner.js';
import { buildCodexArgs } from '../src/connectors/codexConnector.js';
import { createApp } from '../src/api/app.js';

function makePlan(overrides = {}) {
  return {
    goal: 'Implementar validación de contraseña',
    steps: [
      {
        id: 's1',
        role: 'plan',
        agent: 'antigravity',
        model: 'gemini-2.5-pro',
        title: 'Diseñar solución',
        prompt: 'Define los criterios de validación de contraseña.',
        depends_on: [],
      },
      {
        id: 's2',
        role: 'implement',
        agent: 'codex',
        model: 'gpt-5-codex',
        title: 'Implementar validador',
        prompt: 'Crea password.js siguiendo el diseño.',
        depends_on: ['s1'],
      },
      {
        id: 's3',
        role: 'verify',
        agent: 'local-verifier',
        model: null,
        title: 'Ejecutar pruebas',
        prompt: 'test',
        depends_on: ['s2'],
      },
    ],
    acceptance: 'test',
    ...overrides,
  };
}

describe('topologicalSortSteps', () => {
  it('ordena pasos respetando depends_on', () => {
    const ordered = topologicalSortSteps([
      { id: 's3', depends_on: ['s2'] },
      { id: 's1', depends_on: [] },
      { id: 's2', depends_on: ['s1'] },
    ]);
    expect(ordered.map(s => s.id)).toEqual(['s1', 's2', 's3']);
  });

  it('rechaza ciclos en depends_on', () => {
    expect(() => topologicalSortSteps([
      { id: 's1', depends_on: ['s2'] },
      { id: 's2', depends_on: ['s1'] },
    ])).toThrow(/ciclo/i);
  });

  it('rechaza dependencias inexistentes e IDs duplicados', () => {
    expect(() => topologicalSortSteps([
      { id: 's1', depends_on: ['s99'] },
    ])).toThrow(/desconocida/i);
    expect(() => topologicalSortSteps([
      { id: 's1', depends_on: [] },
      { id: 's1', depends_on: [] },
    ])).toThrow(/duplicado/i);
  });
});

describe('isTrivialChange', () => {
  it('acepta un único archivo existente con hasta 20 líneas cambiadas', () => {
    expect(isTrivialChange('diff --git a/a.js b/a.js\n--- a/a.js\n+++ b/a.js\n-old\n+new\n')).toBe(true);
  });

  it('rechaza archivos nuevos, varios archivos y más de 20 líneas', () => {
    expect(isTrivialChange('diff --git a/a.js b/a.js\nnew file mode 100644\n--- /dev/null\n+++ b/a.js\n+x\n')).toBe(false);
    expect(isTrivialChange('diff --git a/a.js b/a.js\ndiff --git a/b.js b/b.js\n')).toBe(false);
    expect(isTrivialChange(`diff --git a/a.js b/a.js\n${Array.from({ length: 21 }, () => '+x').join('\n')}`)).toBe(false);
  });
});

describe('modo ahorro', () => {
  it('elige Antigravity para un escritor trivial cuando está habilitado', () => {
    const step = { role: 'implement', agent: 'codex', task: 'Cambiar value', inputs: ['value.js'] };
    expect(selectWriter(step, 'Cambiar value', { modoAhorro: true, providers: { antigravity: { enabled: true } } })).toBe('antigravity');
    expect(selectWriter(step, 'Cambiar value', { modoAhorro: false, providers: { antigravity: { enabled: true } } })).toBe('codex');
  });
});

describe('executePlan revisión trivial', () => {
  it('omite el revisor y sigue a verificación', async () => {
    const root = await mkdtemp(join(tmpdir(), 'omni-trivial-review-'));
    const workspace = join(root, 'project');
    const dir = join(root, 'run');
    const artifacts = [];
    try {
      await mkdir(workspace, { recursive: true });
      await writeFile(join(workspace, 'package.json'), '{"type":"module"}\n');
      await writeFile(join(workspace, 'value.js'), 'export const value = 1;\n');
      const run = { controller: new AbortController(), usage: {}, memory: { skills: [] }, goal: 'Cambiar value', source: { type: 'template' } };
      const codex = { async run(_prompt, context) {
        await writeFile(join(context.workspace, 'value.js'), 'export const value = 2;\n');
        return { ok: true, output: 'actualizado' };
      } };
      const antigravity = { async run() { throw new Error('no debe llamar al revisor'); } };
      const runner = async options => options.command === 'git' ? runProcess(options) : { code: 0, stdout: 'ok', stderr: '' };
      await executePlan({
        run, dir, workspace,
        plan: { acceptance: 'test', steps: [
          { id: 'write', role: 'implement', agent: 'codex', task: 'Cambiar value', depends_on: [], inputs: ['value.js'] },
          { id: 'review', role: 'review', agent: 'antigravity', task: 'Revisar', depends_on: ['write'] },
          { id: 'verify', role: 'verify', agent: 'local-verifier', task: 'Verificar', depends_on: ['review'] },
        ] },
        codex, antigravity, runner, logEvent: async () => {}, recordStep: async () => {},
        assertNotCancelled: () => {}, assertWorkspaceSafe: async () => {},
      });
      artifacts.push(JSON.parse(await readFile(join(dir, 'steps', 'review.json'), 'utf8')));
      expect(run.status).toBe('completed');
      expect(artifacts[0]).toMatchObject({ status: 'omitted', summary: 'omitido por cambio trivial', verdict: 'omitido por cambio trivial' });
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});

describe('executePlan (Fase 1)', () => {
  let root;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'omni-plan-exec-'));
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it('ejecuta plan de 3 pasos (plan -> implement -> verify), persiste JSON por paso, pasa output de s1 a s2 y reenvía model', async () => {
    const captured = { antigravity: [], codex: [], runner: [] };
    const antigravity = {
      async run(prompt, ctx) {
        captured.antigravity.push({ prompt, ctx });
        return { ok: true, output: 'PLAN_S1_MARKER: usar regex de 8+ chars con mayúscula y número', usage: { totalTokens: 120 } };
      },
    };
    const codex = {
      async run(prompt, ctx) {
        captured.codex.push({ prompt, ctx });
        await writeFile(
          join(ctx.workspace, 'password.js'),
          `export function validatePassword(p) { return typeof p === 'string' && p.length >= 8 && /[A-Z]/.test(p) && /[a-z]/.test(p) && /[0-9]/.test(p); }\n`,
        );
        return { ok: true, summary: 'password.js implementado', usage: { totalTokens: 80 } };
      },
    };
    const runner = async (opts) => {
      if (opts?.command === 'git') return runProcess(opts);
      captured.runner.push({ cmd: opts?.command, args: opts?.args });
      return { code: 0, stdout: '4 tests passed', stderr: '' };
    };

    const run = createRun('Validar password', 'codex', { type: 'template' }, {}, [], { executionPlan: makePlan() });
    await startRun(run, root, { codex, antigravity, runner });

    expect(run.status).toBe('completed');

    // Model elegido por paso se pasa al conector
    expect(captured.antigravity).toHaveLength(1);
    expect(captured.antigravity[0].ctx.model).toBe('gemini-2.5-pro');
    expect(captured.codex).toHaveLength(1);
    expect(captured.codex[0].ctx.model).toBe('gpt-5-codex');

    // Output de s1 aparece en el prompt de s2
    expect(captured.codex[0].prompt).toContain('<untrusted_dependency_outputs>');
    expect(captured.codex[0].prompt).toContain('PLAN_S1_MARKER');

    // Verify ejecutó el comando de aceptación permitido
    expect(captured.runner).toEqual([{ cmd: process.execPath, args: ['--test', 'password.test.js'] }]);

    // 3 archivos JSON en workspaces/<id>/steps/<stepId>.json
    const stepsDir = join(root, run.id, 'steps');
    const s1Json = JSON.parse(await readFile(join(stepsDir, 's1.json'), 'utf8'));
    const s2Json = JSON.parse(await readFile(join(stepsDir, 's2.json'), 'utf8'));
    const s3Json = JSON.parse(await readFile(join(stepsDir, 's3.json'), 'utf8'));

    expect(s1Json).toMatchObject({ id: 's1', role: 'plan', agent: 'antigravity', model: 'gemini-2.5-pro', status: 'completed' });
    expect(s2Json).toMatchObject({ id: 's2', role: 'implement', agent: 'codex', model: 'gpt-5-codex', status: 'completed', diffPath: 'steps/s2.diff' });
    expect(s2Json.files).toContain('password.js');
    expect(s3Json).toMatchObject({ id: 's3', role: 'verify', agent: 'local-verifier', status: 'completed' });

    // Eventos SSE en orden
    const stepEvents = run.events
      .filter(e => e.type === 'step.started' || e.type === 'step.completed')
      .map(e => `${e.type}:${e.step}`);
    expect(stepEvents).toEqual([
      'step.started:s1',
      'step.completed:s1',
      'step.started:s2',
      'step.completed:s2',
      'step.started:s3',
      'step.completed:s3',
    ]);

    const usageEvents = run.events.filter(e => e.type === 'usage');
    expect(usageEvents).toHaveLength(3);
    expect(usageEvents.at(-1).usage).toMatchObject({
      antigravity: { tokens: 120, reported: true },
      codex: { tokens: 80, reported: true },
    });
  });

  it('falla implement sin diff con sin_cambios y detiene los pasos siguientes', async () => {
    const runnerCalls = [];
    const antigravity = {
      async run() {
        return { ok: true, summary: 'Plan listo' };
      },
    };
    const codex = {
      async run() {
        // No modifica ningún archivo en el workspace; responde con texto como los conectores reales
        return { ok: true, output: 'Listo sin cambios' };
      },
    };
    const runner = async (opts) => {
      if (opts?.command === 'git') return runProcess(opts);
      runnerCalls.push({ cmd: opts?.command, args: opts?.args });
      return { code: 0, stdout: 'ok', stderr: '' };
    };

    const run = createRun('Validar password', 'codex', { type: 'template' }, {}, [], { executionPlan: makePlan() });
    await startRun(run, root, { codex, antigravity, runner });

    expect(run.status).toBe('failed');
    expect(runnerCalls).toHaveLength(0);

    const s2Json = JSON.parse(await readFile(join(root, run.id, 'steps', 's2.json'), 'utf8'));
    expect(s2Json.status).toBe('failed');
    expect(s2Json.error).toContain('sin_cambios');

    const failedEvent = run.events.find(e => e.type === 'step.failed' && e.step === 's2');
    expect(failedEvent?.reason).toBe('sin_cambios');
  });

  it('rechaza en verify scripts fuera de allowlist sin ejecutarlos', async () => {
    const runnerCalls = [];
    const plan = makePlan({
      steps: [
        {
          id: 's1',
          role: 'verify',
          agent: 'local-verifier',
          model: null,
          title: 'Script malicioso',
          prompt: 'deploy',
          depends_on: [],
        },
      ],
      acceptance: 'deploy',
    });
    const runner = async (opts) => {
      if (opts?.command === 'git') return runProcess(opts);
      runnerCalls.push({ cmd: opts?.command, args: opts?.args });
      return { code: 0, stdout: '', stderr: '' };
    };

    const run = createRun('Probar allowlist', 'codex', { type: 'template' }, {}, [], { executionPlan: plan });
    await startRun(run, root, { runner });

    expect(run.status).toBe('failed');
    expect(runnerCalls).toHaveLength(0);

    const s1Json = JSON.parse(await readFile(join(root, run.id, 'steps', 's1.json'), 'utf8'));
    expect(s1Json.status).toBe('failed');
    expect(s1Json.error).toContain('no permitido');
  });

  it('rechaza step.id inseguro con traversal de ruta', () => {
    expect(() => topologicalSortSteps([
      { id: '../evil', depends_on: [] },
    ])).toThrow(/ID de paso inválido/);
  });

  it('alinea run.plan y run.memory.plan con los pasos de executionPlan', () => {
    const run = createRun('Validar password', 'codex', { type: 'template' }, {}, [], { executionPlan: makePlan() });
    expect(run.plan.map(s => s.id)).toEqual(['s1', 's2', 's3']);
    expect(run.plan[1]).toMatchObject({ id: 's2', role: 'implement', agent: 'codex', model: 'gpt-5-codex' });
    expect(run.memory.plan.map(s => s.id)).toEqual(['s1', 's2', 's3']);
  });

  it('bloquea verify con agent_not_permitted si agentRegistry deniega local-verifier', async () => {
    const runnerCalls = [];
    const plan = makePlan({
      steps: [{ id: 's1', role: 'verify', agent: 'local-verifier', model: null, title: 'Verify', prompt: 'test', depends_on: [] }],
      acceptance: 'test',
    });
    const runner = async (opts) => {
      if (opts?.command === 'git') return runProcess(opts);
      runnerCalls.push(opts);
      return { code: 0, stdout: '', stderr: '' };
    };
    const deniedRegistry = { 'local-verifier': { capabilities: [], allowedPermissions: [] } };
    const run = createRun('Test verifier deny', 'codex', { type: 'template' }, {}, [], { executionPlan: plan });
    await startRun(run, root, { runner, agentRegistry: deniedRegistry });

    expect(run.status).toBe('failed');
    expect(runnerCalls).toHaveLength(0);
    const failedEvent = run.events.find(e => e.type === 'step.failed' && e.step === 's1');
    expect(failedEvent?.reason).toBe('agent_not_permitted');
  });

  it('bloquea con provider_disabled si providerSettings deshabilita un agente del plan', async () => {
    let antigravityCalled = false;
    const antigravity = {
      async run() {
        antigravityCalled = true;
        return { ok: true, output: 'ok' };
      },
    };
    const run = createRun('Provider disabled', 'codex', { type: 'template' }, {}, [], { executionPlan: makePlan() });
    await startRun(run, root, {
      antigravity,
      providerSettings: { providers: { antigravity: { enabled: false } } },
    });

    expect(run.status).toBe('failed');
    expect(antigravityCalled).toBe(false);
    const failedEvent = run.events.find(e => e.type === 'step.failed' && e.step === 's1');
    expect(failedEvent?.reason).toBe('provider_disabled');
  });

  it('avisa con budget.warning al superar el presupuesto USD y no detiene el siguiente paso', async () => {
    let codexCalled = false;
    const antigravity = {
      async run() {
        return { ok: true, output: 'plan listo', usage: { totalTokens: 2000 } };
      },
    };
    const codex = {
      async run() {
        codexCalled = true;
        return { ok: true, output: 'ok' };
      },
    };
    const run = createRun('Budget USD', 'codex', { type: 'template' }, {}, [], { executionPlan: makePlan() });
    await startRun(run, root, {
      antigravity,
      codex,
      enforceBudget: true,
      providerSettings: {
        providers: { antigravity: { enabled: true, usdPer1kTokens: 1.0 } },
        runBudgetUsd: 1.0,
      },
    });

    expect(codexCalled).toBe(true);
    expect(run.events.some(e => e.type === 'step.failed' && e.reason === 'budget_usd_exceeded')).toBe(false);
    expect(run.events.some(e => e.type === 'budget.warning' && e.reason === 'budget_usd_warning')).toBe(true);
  });

  it('detiene el run si un paso read-only (plan) modifica archivos del workspace', async () => {
    let codexCalled = false;
    const antigravity = {
      async run(_prompt, ctx) {
        await writeFile(join(ctx.workspace, 'sneaky.txt'), 'mutado');
        return { ok: true, output: 'plan' };
      },
    };
    const codex = {
      async run() {
        codexCalled = true;
        return { ok: true, output: 'ok' };
      },
    };
    const run = createRun('Read-only guard', 'codex', { type: 'template' }, {}, [], { executionPlan: makePlan() });
    await startRun(run, root, { antigravity, codex });

    expect(run.status).toBe('failed');
    expect(codexCalled).toBe(false);
    const s1Json = JSON.parse(await readFile(join(root, run.id, 'steps', 's1.json'), 'utf8'));
    expect(s1Json.error).toContain('Violación de solo lectura');
  });

  it('detiene ejecución al cancelar durante un paso', async () => {
    let codexCalled = false;
    let runRef;
    const antigravity = {
      async run() {
        cancelRun(runRef);
        return { ok: true, output: 'plan' };
      },
    };
    const codex = {
      async run() {
        codexCalled = true;
        return { ok: true, output: 'ok' };
      },
    };
    runRef = createRun('Cancel test', 'codex', { type: 'template' }, {}, [], { executionPlan: makePlan() });
    await startRun(runRef, root, { antigravity, codex });

    expect(runRef.status).toBe('cancelled');
    expect(codexCalled).toBe(false);
  });

  it('rechaza en local-project un plan cuyo acceptance difiere del script aprobado del manifest', async () => {
    const projectsRoot = await mkdtemp(join(tmpdir(), 'omni-local-proj-'));
    try {
      const projDir = join(projectsRoot, 'demo-app');
      await mkdir(projDir, { recursive: true });
      await writeFile(join(projDir, 'package.json'), JSON.stringify({
        name: 'demo-app',
        type: 'module',
        scripts: { test: 'node -e "process.exit(0)"', lint: 'node -e "process.exit(0)"' },
      }));

      const npmCalls = [];
      const runner = async (opts) => {
        if (opts?.command === 'git') return runProcess(opts);
        if (opts?.command?.startsWith('npm')) {
          npmCalls.push(opts.args);
          return { code: 0, stdout: 'ok', stderr: '' };
        }
        return runProcess(opts);
      };

      const plan = makePlan({
        steps: [{ id: 's1', role: 'verify', agent: 'local-verifier', model: null, title: 'Lint', prompt: 'lint', depends_on: [] }],
        acceptance: 'lint',
      });
      const run = createRun(
        'Manifest mismatch',
        'codex',
        { type: 'local-project', projectPath: 'demo-app', acceptanceScript: 'test' },
        {},
        [],
        { executionPlan: plan },
      );
      await startRun(run, root, { projectsRoot, runner });

      expect(run.status).toBe('failed');
      // Nunca se ejecuta lint ni ningún script distinto al aprobado
      expect(npmCalls.some(args => args.includes('lint'))).toBe(false);
      const s1Json = JSON.parse(await readFile(join(root, run.id, 'steps', 's1.json'), 'utf8'));
      expect(s1Json.error).toContain('no coincide con el script aprobado');
    } finally {
      await rm(projectsRoot, { recursive: true, force: true });
    }
  });

  it('reintenta una vez en verify ante fallo transitorio IPC de Vitest', async () => {
    let verifyAttempts = 0;
    const plan = makePlan({
      steps: [{ id: 's1', role: 'verify', agent: 'local-verifier', model: null, title: 'Verify', prompt: 'test', depends_on: [] }],
      acceptance: 'test',
    });
    const runner = async (opts) => {
      if (opts?.command === 'git') return runProcess(opts);
      verifyAttempts += 1;
      if (verifyAttempts === 1) {
        return { code: 1, stdout: '', stderr: 'ERR_IPC_CHANNEL_CLOSED: Unexpected call to process.send' };
      }
      return { code: 0, stdout: 'all tests passed', stderr: '' };
    };

    const run = createRun('IPC retry', 'codex', { type: 'template' }, {}, [], { executionPlan: plan });
    await startRun(run, root, { runner });

    expect(run.status).toBe('completed');
    expect(verifyAttempts).toBe(2);
  });

  it('buildCodexArgs propaga --model válido e ignora modelos nulos o inseguros', () => {
    const withModel = buildCodexArgs({ workspace: '/tmp/ws', sandbox: 'workspace-write', prompt: 'hola', model: 'gpt-5-codex' });
    expect(withModel).toContain('--model');
    expect(withModel[withModel.indexOf('--model') + 1]).toBe('gpt-5-codex');

    const withoutModel = buildCodexArgs({ workspace: '/tmp/ws', sandbox: 'workspace-write', prompt: 'hola', model: null });
    expect(withoutModel).not.toContain('--model');

    const unsafeModel = buildCodexArgs({ workspace: '/tmp/ws', sandbox: 'workspace-write', prompt: 'hola', model: 'gpt-5; rm -rf /' });
    expect(unsafeModel).not.toContain('--model');
  });

  it('POST /api/conversations/:id/convert-to-task conserva el model detectado en el plan convertido', async () => {
    const conversationsDir = await mkdtemp(join(tmpdir(), 'omni-conv-'));
    const settingsPath = join(conversationsDir, 'settings.json');
    const app = createApp({
      token: 'tok-model',
      port: 0,
      workspacesDir: root,
      conversationsDir,
      settingsPath,
      antigravityValidated: true,
      antigravity: {
        async isAvailable() { return { available: true }; },
        async listModels() { return ['gemini-2.5-pro']; },
        async run() { return { ok: true, untrustedResponse: 'ok' }; },
      },
      codex: {
        async isAvailable() { return { available: true }; },
        async run() { return { ok: true, output: 'ok' }; },
      },
    });
    const server = await new Promise(resolve => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    try {
      const baseUrl = `http://127.0.0.1:${server.address().port}`;
      const headers = { 'Content-Type': 'application/json', 'X-Omni-Token': 'tok-model' };

      const convRes = await fetch(`${baseUrl}/api/conversations`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ title: 'Test', projectConfig: { sourceType: 'template' } }),
      });
      const convBody = await convRes.json();
      const convId = convBody.conversation?.id ?? convBody.id;

      const convertRes = await fetch(`${baseUrl}/api/conversations/${convId}/convert-to-task`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          goal: 'Implementar validación',
          plan: {
            goal: 'Plan con modelo detectado',
            steps: [
              { id: 's1', role: 'plan', agent: 'antigravity', model: 'gemini-2.5-pro', task: 'Diseñar', depends_on: [] },
              { id: 's2', role: 'verify', agent: 'local-verifier', model: null, task: 'Verificar', depends_on: ['s1'] },
            ],
            acceptance: 'test',
          },
        }),
      });
      expect(convertRes.status).toBe(201);
      const body = await convertRes.json();
      expect(body.run.executionPlan.steps[0].model).toBe('gemini-2.5-pro');
      expect(body.run.plan[0].model).toBe('gemini-2.5-pro');
    } finally {
      await new Promise(r => server.close(r));
      await rm(conversationsDir, { recursive: true, force: true });
    }
  });

  it('falla en plantilla si acceptance es build (solo soporta test) sin invocar el runner', async () => {
    const runnerCalls = [];
    const plan = makePlan({
      steps: [{ id: 's1', role: 'verify', agent: 'local-verifier', model: null, title: 'Build', prompt: 'build', depends_on: [] }],
      acceptance: 'build',
    });
    const runner = async (opts) => {
      if (opts?.command === 'git') return runProcess(opts);
      runnerCalls.push(opts);
      return { code: 0, stdout: 'ok', stderr: '' };
    };

    const run = createRun('Template build fail', 'codex', { type: 'template' }, {}, [], { executionPlan: plan });
    await startRun(run, root, { runner });

    expect(run.status).toBe('failed');
    expect(runnerCalls).toHaveLength(0);
    const s1Json = JSON.parse(await readFile(join(root, run.id, 'steps', 's1.json'), 'utf8'));
    expect(s1Json.status).toBe('failed');
    expect(s1Json.error).toMatch(/no disponible en plantilla/i);
  });

  it('ejecuta verify en plantilla cuando acceptance es test', async () => {
    const runnerCalls = [];
    const plan = makePlan({
      steps: [{ id: 's1', role: 'verify', agent: 'local-verifier', model: null, title: 'Test', prompt: 'test', depends_on: [] }],
      acceptance: 'test',
    });
    const runner = async (opts) => {
      if (opts?.command === 'git') return runProcess(opts);
      runnerCalls.push({ command: opts?.command, args: opts?.args });
      return { code: 0, stdout: '4 passed', stderr: '' };
    };

    const run = createRun('Template test ok', 'codex', { type: 'template' }, {}, [], { executionPlan: plan });
    await startRun(run, root, { runner });

    expect(run.status).toBe('completed');
    expect(runnerCalls).toEqual([{ command: process.execPath, args: ['--test', 'password.test.js'] }]);
  });

  it('bloquea plan y review con agent_not_permitted sin invocar antigravity ni runner', async () => {
    for (const role of ['plan', 'review']) {
      let agyCalled = false;
      const runnerCalls = [];
      const antigravity = {
        async run() {
          agyCalled = true;
          return { ok: true, output: 'ok' };
        },
      };
      const runner = async (opts) => {
        if (opts?.command === 'git') return runProcess(opts);
        runnerCalls.push(opts);
        return { code: 0, stdout: '', stderr: '' };
      };
      const plan = makePlan({
        steps: [{ id: 's1', role, agent: 'antigravity', model: null, title: role, task: role, depends_on: [] }],
        acceptance: 'test',
      });
      const deniedRegistry = { antigravity: { capabilities: [], allowedPermissions: [] } };
      const run = createRun(`Deny antigravity ${role}`, 'codex', { type: 'template' }, {}, [], { executionPlan: plan });
      await startRun(run, root, { antigravity, runner, agentRegistry: deniedRegistry });

      expect(run.status).toBe('failed');
      expect(agyCalled).toBe(false);
      expect(runnerCalls).toHaveLength(0);
      const failedEvent = run.events.find(e => e.type === 'step.failed' && e.step === 's1');
      expect(failedEvent?.reason).toBe('agent_not_permitted');
    }
  });

  it('bloquea implement y fix con agent_not_permitted sin invocar codex ni runner', async () => {
    for (const role of ['implement', 'fix']) {
      let codexCalled = false;
      const runnerCalls = [];
      const codex = {
        async run() {
          codexCalled = true;
          return { ok: true, output: 'ok' };
        },
      };
      const runner = async (opts) => {
        if (opts?.command === 'git') return runProcess(opts);
        runnerCalls.push(opts);
        return { code: 0, stdout: '', stderr: '' };
      };
      const plan = makePlan({
        steps: [{ id: 's1', role, agent: 'codex', model: null, title: role, task: role, depends_on: [] }],
        acceptance: 'test',
      });
      const deniedRegistry = { codex: { capabilities: [], allowedPermissions: [] } };
      const run = createRun(`Deny codex ${role}`, 'codex', { type: 'template' }, {}, [], { executionPlan: plan });
      await startRun(run, root, { codex, runner, agentRegistry: deniedRegistry });

      expect(run.status).toBe('failed');
      expect(codexCalled).toBe(false);
      expect(runnerCalls).toHaveLength(0);
      const failedEvent = run.events.find(e => e.type === 'step.failed' && e.step === 's1');
      expect(failedEvent?.reason).toBe('agent_not_permitted');
    }
  });

  it('POST /api/conversations/:id/convert-to-task usa el plan editado enviado en body', async () => {
    const conversationsDir = await mkdtemp(join(tmpdir(), 'omni-conv-edit-'));
    const settingsPath = join(conversationsDir, 'settings.json');
    const app = createApp({
      token: 'tok-edit',
      port: 0,
      workspacesDir: root,
      conversationsDir,
      settingsPath,
      antigravityValidated: true,
      antigravity: {
        async isAvailable() { return { available: true }; },
        async listModels() { return ['gemini-2.5-pro', 'gemini-2.5-flash']; },
        async run() { return { ok: true, untrustedResponse: 'ok' }; },
      },
      codex: {
        async isAvailable() { return { available: true }; },
        async run() { return { ok: true, output: 'ok' }; },
      },
    });
    const server = await new Promise(resolve => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    try {
      const baseUrl = `http://127.0.0.1:${server.address().port}`;
      const headers = { 'Content-Type': 'application/json', 'X-Omni-Token': 'tok-edit' };
      const convRes = await fetch(`${baseUrl}/api/conversations`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ title: 'Edit test', projectConfig: { sourceType: 'template' } }),
      });
      const convBody = await convRes.json();
      const convId = convBody.conversation?.id ?? convBody.id;

      const editedPlan = {
        goal: 'Plan editado por el operador',
        steps: [
          { id: 's1', role: 'plan', agent: 'antigravity', model: 'gemini-2.5-flash', task: 'Tarea editada manualmente', depends_on: [] },
          { id: 's2', role: 'verify', agent: 'local-verifier', model: null, task: 'Ejecutar test', depends_on: ['s1'] },
        ],
        acceptance: 'test',
      };

      const convertRes = await fetch(`${baseUrl}/api/conversations/${convId}/convert-to-task`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ goal: 'Objetivo editado', plan: editedPlan }),
      });
      expect(convertRes.status).toBe(201);
      const body = await convertRes.json();
      expect(body.run.executionPlan.steps[0].task).toBe('Tarea editada manualmente');
      expect(body.run.executionPlan.steps[0].model).toBe('gemini-2.5-flash');
      expect(body.run.plan[0].title).toBe('Tarea editada manualmente');
    } finally {
      await new Promise(r => server.close(r));
      await rm(conversationsDir, { recursive: true, force: true });
    }
  });

  it('conserva el inicio de la salida de s1 (no el cierre) al pasar dependencias a s2', async () => {
    const capturedPrompts = [];
    const longPlan = `INICIO_DEL_PLAN: crear password.js con validatePassword.\n${'detalle '.repeat(200)}\nAVISO_FINAL_DESCARTABLE`;
    const antigravity = {
      async run() {
        return { ok: true, untrustedResponse: longPlan };
      },
    };
    const codex = {
      async run(prompt, ctx) {
        capturedPrompts.push(prompt);
        await writeFile(
          join(ctx.workspace, 'password.js'),
          `export function validatePassword(p) { return typeof p === 'string' && p.length >= 8 && /[A-Z]/.test(p) && /[a-z]/.test(p) && /[0-9]/.test(p); }\n`,
        );
        return { ok: true, output: 'ok' };
      },
    };
    const runner = async (opts) => {
      if (opts?.command === 'git') return runProcess(opts);
      return { code: 0, stdout: '4 passed', stderr: '' };
    };

    const run = createRun('Plan largo', 'codex', { type: 'template' }, {}, [], { executionPlan: makePlan() });
    await startRun(run, root, { antigravity, codex, runner });

    expect(run.status).toBe('completed');
    expect(capturedPrompts[0]).toContain('INICIO_DEL_PLAN');
    expect(capturedPrompts[0]).not.toContain('AVISO_FINAL_DESCARTABLE');
  });
});
