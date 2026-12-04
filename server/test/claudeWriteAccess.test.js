import { describe, it, expect } from 'vitest';
import { buildClaudeArgs, createClaudeConnector, parseClaudeOutput } from '../src/connectors/claudeConnector.js';
import { validatePlan } from '../src/orchestrator/chatOrchestrator.js';
import { canAgentRun } from '../src/orchestrator/router.js';
import { createUsageState, recordProviderUsage, usageSnapshot } from '../src/metrics/usageTracker.js';

const okJson = result => JSON.stringify({ type: 'result', subtype: 'success', is_error: false, result });

describe('Claude con acceso de escritura en la copia', () => {
  it('modo escritura da Edit y Write con acceptEdits, y nunca Bash', () => {
    const args = buildClaudeArgs({ prompt: 'Corrige', sandbox: 'workspace-write', addDir: '/copia' });
    expect(args[args.indexOf('--tools') + 1]).toBe('Read,Grep,Glob,Edit,Write');
    expect(args[args.indexOf('--permission-mode') + 1]).toBe('acceptEdits');
    expect(args[args.indexOf('--add-dir') + 1]).toBe('/copia');
    expect(args.join(' ')).not.toMatch(/Bash/);
    expect(args.slice(-2)).toEqual(['-p', 'Corrige']);
  });

  it('modo solo lectura no pide acceptEdits', () => {
    const args = buildClaudeArgs({ prompt: 'Lee' });
    expect(args).not.toContain('--permission-mode');
    expect(args[args.indexOf('--tools') + 1]).toBe('Read,Grep,Glob');
  });

  it('escribir sin copia de trabajo falla sin llamar al CLI', async () => {
    let called = false;
    const conn = createClaudeConnector({ runner: async () => { called = true; return { code: 0, stdout: okJson('x'), stderr: '' }; } });
    const res = await conn.run('Corrige', { sandbox: 'workspace-write' });
    expect(res.ok).toBe(false);
    expect(called).toBe(false);
  });

  it('el plan acepta claude y antigravity para implement y fix, pero no para verify', () => {
    const plan = (agent, role) => ({
      goal: 'g', acceptance: 'test', risks: [],
      steps: [
        { id: 's1', agent: 'antigravity', role: 'plan', task: 'planear', depends_on: [], inputs: [], expected_output: 'lista' },
        { id: 's2', agent, role, task: 'corregir', depends_on: ['s1'], inputs: [], expected_output: 'diff' },
        { id: 's3', agent: 'local-verifier', role: 'verify', task: 'probar', depends_on: ['s2'], inputs: [], expected_output: 'resultado' },
      ],
    });
    expect(validatePlan(plan('claude', 'implement'))).not.toBeNull();
    expect(validatePlan(plan('claude', 'fix'))).not.toBeNull();
    expect(validatePlan(plan('claude', 'verify'))).toBeNull();
    expect(validatePlan(plan('antigravity', 'implement'))).not.toBeNull();
    expect(validatePlan(plan('antigravity', 'verify'))).toBeNull();
  });

  it('el router permite a claude escribir en copia y leer, pero no ejecutar comandos', () => {
    expect(canAgentRun('claude', 'code-write', 'workspace-write')).toBe(true);
    expect(canAgentRun('claude', 'review', 'read-only')).toBe(true);
    expect(canAgentRun('claude', 'verify', 'local-fixed-command')).toBe(false);
  });

  it('el consumo de claude se registra y entra al total', () => {
    const usage = createUsageState({}, { rates: { claude: 0.01 } });
    recordProviderUsage(usage, 'claude', 1000);
    const snap = usageSnapshot(usage);
    expect(snap.claude.tokens).toBe(1000);
    expect(snap.claude.budget).toBe(40000);
    expect(snap.claude.costUsd).toBeCloseTo(0.01, 6);
    expect(snap.costUsd).toBeCloseTo(0.01, 6);
  });
});

describe('esfuerzo y tope por llamada en Claude', () => {
  it('pasa --effort y --max-budget-usd solo con valores válidos', () => {
    const args = buildClaudeArgs({ prompt: 'x', effort: 'low', maxBudgetUsd: 0.5 });
    expect(args[args.indexOf('--effort') + 1]).toBe('low');
    expect(args[args.indexOf('--max-budget-usd') + 1]).toBe('0.5');
    const bad = buildClaudeArgs({ prompt: 'x', effort: 'turbo', maxBudgetUsd: -1 });
    expect(bad).not.toContain('--effort');
    expect(bad).not.toContain('--max-budget-usd');
  });

  it('detecta el corte por presupuesto del CLI', () => {
    const out = JSON.stringify({ type: 'result', subtype: 'error_max_budget_usd', is_error: true });
    expect(parseClaudeOutput(out)).toMatchObject({ error: 'budget_exceeded', budgetExceeded: true });
  });
});

describe('tokens y diagnóstico de Claude', () => {
  it('lee los tokens de entrada y salida de la respuesta', () => {
    const out = JSON.stringify({ type: 'result', subtype: 'success', is_error: false, result: 'ok', usage: { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 999 } });
    expect(parseClaudeOutput(out).usage).toEqual({ totalTokens: 15 });
  });
});
