import { describe, it, expect } from 'vitest';
import { runOrchestratorChat, validatePlan, orchestratorPlanSchema } from '../src/orchestrator/chatOrchestrator.js';

function fakeAntigravity(payload, prompts = []) {
  return {
    async isAvailable() { return { available: true }; },
    async run(prompt) {
      prompts.push(prompt);
      return { ok: true, untrustedResponse: typeof payload === 'string' ? payload : JSON.stringify(payload) };
    },
  };
}

const validPlan = {
  goal: 'Corregir el login',
  steps: [
    { id: 's1', agent: 'antigravity', role: 'plan', task: 'Localizar el flujo de login', depends_on: [], inputs: ['src/auth'], expected_output: 'lista de archivos' },
    { id: 's2', agent: 'codex', role: 'fix', task: 'Corregir la validación', depends_on: ['s1'], inputs: [], expected_output: 'diff' },
    { id: 's3', agent: 'local-verifier', role: 'verify', task: 'Ejecutar pruebas', depends_on: ['s2'], inputs: [], expected_output: 'resultado' },
  ],
  acceptance: 'test',
  risks: ['cambios en sesiones'],
};

describe('Orquestador de chat con proyecto y plan', () => {
  it('incluye el proyecto seleccionado en el prompt y no pide seleccionarlo de nuevo', async () => {
    const prompts = [];
    const res = await runOrchestratorChat({
      text: 'Revisa el proyecto seleccionado',
      hasProject: true,
      project: { name: 'prueba-omnipilot', acceptance: 'test' },
      antigravity: fakeAntigravity({ reply: 'Listo.', intent: 'chat', actions: [], plan: null }, prompts),
    });
    expect(res.ok).toBe(true);
    expect(prompts[0]).toContain('Proyecto seleccionado: prueba-omnipilot');
    expect(prompts[0]).toContain('script de aceptación: test');
    expect(prompts[0]).toContain('No pidas seleccionar proyecto');
  });

  it('sin proyecto, una tarea de código devuelve needs-project sin llamar al agente', async () => {
    const prompts = [];
    const res = await runOrchestratorChat({
      text: 'Vamos a programar el login',
      antigravity: fakeAntigravity({ reply: 'x', intent: 'chat', actions: [] }, prompts),
    });
    expect(res.type).toBe('needs-project');
    expect(prompts).toHaveLength(0);
  });

  it('acepta un plan válido y lo devuelve junto con la respuesta', async () => {
    const res = await runOrchestratorChat({
      text: 'Implementa la corrección del login',
      hasProject: true,
      project: { name: 'prueba-omnipilot', acceptance: 'test' },
      antigravity: fakeAntigravity({ reply: 'Plan de tres pasos listo.', intent: 'ready-to-execute', actions: ['convert-to-task'], plan: validPlan }),
    });
    expect(res.ok).toBe(true);
    expect(res.text).toBe('Plan de tres pasos listo.');
    expect(res.plan.steps.map(s => s.id)).toEqual(['s1', 's2', 's3']);
    expect(res.plan.acceptance).toBe('test');
  });

  it('descarta un plan con agente que no corresponde al rol, pero conserva la respuesta', async () => {
    const bad = { ...validPlan, steps: [{ ...validPlan.steps[1], agent: 'antigravity' }] };
    const res = await runOrchestratorChat({
      text: 'Implementa algo',
      hasProject: true,
      antigravity: fakeAntigravity({ reply: 'Respuesta válida.', intent: 'chat', actions: [], plan: bad }),
    });
    expect(res.text).toBe('Respuesta válida.');
    expect(res.plan).toBeNull();
  });

  it('descarta un plan con dependencia desconocida o posterior', () => {
    const bad = { ...validPlan, steps: [{ ...validPlan.steps[1], depends_on: ['s9'] }] };
    expect(validatePlan(bad)).toBeNull();
  });

  it('rechaza scripts de aceptación fuera de la lista permitida', () => {
    expect(orchestratorPlanSchema.safeParse({ ...validPlan, acceptance: 'rm -rf .' }).success).toBe(false);
    expect(validatePlan({ ...validPlan, acceptance: 'build' })).not.toBeNull();
  });

  it('una respuesta en texto plano no trae plan', async () => {
    const res = await runOrchestratorChat({
      text: 'Hola',
      antigravity: fakeAntigravity('Hola, ¿en qué te ayudo?'),
    });
    expect(res.ok).toBe(true);
    expect(res.plan).toBeNull();
  });

  it('el nivel de tokens limita las palabras de la respuesta', async () => {
    const long = Array.from({ length: 400 }, (_, i) => `palabra${i}`).join(' ');
    const low = await runOrchestratorChat({ text: 'Hola', tokenLevel: 'low', antigravity: fakeAntigravity({ reply: long, intent: 'chat', actions: [] }) });
    const high = await runOrchestratorChat({ text: 'Hola', tokenLevel: 'high', antigravity: fakeAntigravity({ reply: long, intent: 'chat', actions: [] }) });
    expect(low.text.split(/\s+/).length).toBeLessThanOrEqual(91);
    expect(high.text.split(/\s+/).length).toBeGreaterThan(200);
    expect(high.text.split(/\s+/).length).toBeLessThanOrEqual(321);
  });

  it('el nivel bajo descarta planes con más pasos de su límite', async () => {
    const four = { ...validPlan, steps: [
      { id: 'a', agent: 'antigravity', role: 'plan', task: 'uno', depends_on: [] },
      { id: 'b', agent: 'antigravity', role: 'review', task: 'dos', depends_on: ['a'] },
      { id: 'c', agent: 'codex', role: 'implement', task: 'tres', depends_on: ['b'] },
      { id: 'd', agent: 'local-verifier', role: 'verify', task: 'cuatro', depends_on: ['c'] },
    ] };
    const low = await runOrchestratorChat({ text: 'Implementa', hasProject: true, tokenLevel: 'low', antigravity: fakeAntigravity({ reply: 'ok', intent: 'ready-to-execute', actions: [], plan: four }) });
    const high = await runOrchestratorChat({ text: 'Implementa', hasProject: true, tokenLevel: 'high', antigravity: fakeAntigravity({ reply: 'ok', intent: 'ready-to-execute', actions: [], plan: four }) });
    expect(low.plan).toBeNull();
    expect(high.plan.steps).toHaveLength(4);
  });

  it('el modelo de un paso solo se conserva si está en la lista disponible', () => {
    const withModel = { ...validPlan, steps: [{ ...validPlan.steps[0], model: 'gemini-4-neon-high' }, validPlan.steps[1], validPlan.steps[2]] };
    const ok = validatePlan(withModel, { maxSteps: 8, availableModels: { antigravity: ['gemini-4-neon-high'], codex: [] } });
    expect(ok.steps[0].model).toBe('gemini-4-neon-high');
    const unknown = validatePlan(withModel, { maxSteps: 8, availableModels: { antigravity: ['otro'], codex: [] } });
    expect(unknown.steps[0].model).toBeNull();
  });

  it('el verificador nunca recibe modelo', () => {
    const withModel = { ...validPlan, steps: [...validPlan.steps.slice(0, 2), { ...validPlan.steps[2], model: 'x' }] };
    const plan = validatePlan(withModel, { maxSteps: 8, availableModels: { 'local-verifier': ['x'] } });
    expect(plan.steps[2].model).toBeNull();
  });

  it('el nivel alto usa el esfuerzo predeterminado y los demás niveles esfuerzo bajo', async () => {
    const efforts = {};
    for (const level of ['low', 'medium', 'high']) {
      const seen = [];
      const agy = {
        async isAvailable() { return { available: true }; },
        async run(_prompt, opts) { seen.push(opts.effort); return { ok: true, untrustedResponse: JSON.stringify({ reply: 'ok', intent: 'chat', actions: [] }) }; },
      };
      await runOrchestratorChat({ text: 'Hola', tokenLevel: level, style: 'fast', antigravity: agy });
      efforts[level] = seen[0];
    }
    expect(efforts).toEqual({ low: 'low', medium: 'low', high: undefined });
  });

  it('el prompt prohíbe describir comandos en el texto de la respuesta', async () => {
    const prompts = [];
    await runOrchestratorChat({ text: 'Hola', antigravity: fakeAntigravity({ reply: 'ok', intent: 'chat', actions: [] }, prompts) });
    expect(prompts[0]).toContain('no describas comandos');
  });
});
