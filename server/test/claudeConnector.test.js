import { describe, it, expect } from 'vitest';
import { createClaudeConnector, buildClaudeArgs, parseClaudeOutput } from '../src/connectors/claudeConnector.js';
import { runOrchestratorChat } from '../src/orchestrator/chatOrchestrator.js';

const okJson = result => JSON.stringify({ type: 'result', subtype: 'success', is_error: false, result });

describe('Claude connector (herramientas de solo lectura)', () => {
  it('construye argumentos de solo lectura, sin persistir sesión y con el prompt al final', () => {
    const args = buildClaudeArgs({ prompt: 'Hola' });
    expect(args[args.indexOf('--tools') + 1]).toBe('Read,Grep,Glob');
    expect(args[args.indexOf('--allowedTools') + 1]).toBe('Read,Grep,Glob');
    expect(args).not.toContain('Bash');
    expect(args).not.toContain('--add-dir');
    expect(args.slice(-2)).toEqual(['-p', 'Hola']);
    expect(args).toContain('--no-session-persistence');
    expect(args).toContain('json');
    expect(args).not.toContain('--model');
  });

  it('rechaza modelos con caracteres raros', () => {
    expect(buildClaudeArgs({ prompt: 'x', model: 'sonnet-5-5; rm' })).not.toContain('--model');
    expect(buildClaudeArgs({ prompt: 'x', model: 'claude-sonnet-5-5' })).toContain('--model');
  });

  it('extrae el texto de un resultado exitoso', async () => {
    const calls = [];
    const runner = async (opts) => { calls.push(opts); return { code: 0, stdout: okJson('Plan listo'), stderr: '', error: null, timedOut: false, cancelled: false }; };
    const conn = createClaudeConnector({ runner });
    const res = await conn.run('Haz un plan', { workspace: '/tmp/x' });
    expect(res.ok).toBe(true);
    expect(res.untrustedResponse).toBe('Plan listo');
    expect(calls[0].cwd).toBe('/tmp/x');
  });

  it('devuelve error si el CLI falla, hace timeout o responde JSON inválido', async () => {
    const failing = createClaudeConnector({ runner: async () => ({ code: 1, stdout: '', stderr: 'boom', error: null, timedOut: false, cancelled: false }) });
    expect((await failing.run('x')).ok).toBe(false);

    const timeout = createClaudeConnector({ runner: async () => ({ code: null, stdout: '', stderr: '', error: null, timedOut: true, cancelled: false }) });
    const t = await timeout.run('x');
    expect(t.ok).toBe(false);
    expect(t.timedOut).toBe(true);

    expect(parseClaudeOutput('no es json').error).toMatch(/inválida/);
    expect(parseClaudeOutput(JSON.stringify({ is_error: true, subtype: 'error', result: 'x' })).error).toMatch(/error/);
  });

  it('isAvailable reporta disponible solo si --version sale bien', async () => {
    const ok = createClaudeConnector({ runner: async () => ({ code: 0, stdout: '2.1.332 (Claude Code)\n', stderr: '', error: null, timedOut: false, cancelled: false }) });
    expect((await ok.isAvailable()).available).toBe(true);
    const missing = createClaudeConnector({ runner: async () => ({ code: null, stdout: '', stderr: '', error: 'ENOENT', timedOut: false, cancelled: false }) });
    expect((await missing.isAvailable()).available).toBe(false);
  });
});

describe('Claude como orquestador de chat', () => {
  const plan = {
    reply: 'Plan listo.',
    intent: 'ready-to-execute',
    actions: ['convert-to-task'],
    plan: {
      goal: 'Mejorar README',
      steps: [
        { id: 's1', agent: 'antigravity', role: 'plan', task: 'Leer README', depends_on: [], inputs: [], expected_output: 'propuesta' },
        { id: 's2', agent: 'codex', role: 'implement', task: 'Aplicar', depends_on: ['s1'], inputs: [], expected_output: 'diff' },
      ],
      acceptance: 'test',
      risks: [],
    },
  };
  const fakeClaude = (text, seen = []) => ({
    async isAvailable() { return { available: true }; },
    async run(prompt, opts) { seen.push({ prompt, opts }); return { ok: true, untrustedResponse: text, timedOut: false, cancelled: false, error: null }; },
  });
  const offline = { async isAvailable() { return { available: false }; }, async run() { throw new Error('no debe llamarse'); } };

  it('provider claude fijo devuelve el plan validado de Claude', async () => {
    const seen = [];
    const res = await runOrchestratorChat({
      provider: 'claude',
      text: 'Implementa el README',
      hasProject: true,
      antigravity: offline,
      codex: offline,
      claude: fakeClaude(JSON.stringify(plan), seen),
    });
    expect(res.ok).toBe(true);
    expect(res.provider).toBe('claude');
    expect(res.plan.steps).toHaveLength(2);
    expect(seen[0].prompt).toContain('Eres el Orquestador de OmniPilot Lite');
  });

  it('provider claude fijo no hace respaldo a otro proveedor', async () => {
    const res = await runOrchestratorChat({
      provider: 'claude',
      text: 'Hola',
      antigravity: fakeClaude('{"reply":"desde agy","intent":"chat","actions":[]}'),
      codex: offline,
      claude: { async isAvailable() { return { available: false }; }, async run() { throw new Error('x'); } },
    });
    expect(res.ok).toBe(false);
    expect(res.text).toMatch(/Ningún proveedor/);
  });

  it('automático usa Claude como último respaldo cuando agy y Codex no están disponibles', async () => {
    const res = await runOrchestratorChat({
      provider: 'auto',
      text: 'Hola',
      antigravity: offline,
      codex: offline,
      claude: fakeClaude('{"reply":"Hola desde Claude.","intent":"chat","actions":[]}'),
    });
    expect(res.ok).toBe(true);
    expect(res.provider).toBe('claude');
    expect(res.text).toBe('Hola desde Claude.');
  });
});
