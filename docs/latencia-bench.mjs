import { performance } from 'node:perf_hooks';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { antigravityConnector } from '../server/src/connectors/antigravityConnector.js';
import { codexConnector } from '../server/src/connectors/codexConnector.js';
import { claudeConnector } from '../server/src/connectors/claudeConnector.js';
import { validatePlan, orchestratorReplySchema, buildBoundedChatContext } from '../server/src/orchestrator/chatOrchestrator.js';

const RUNS = 5;
const WORKSPACE = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const USER_TEXT = 'Prepara un plan breve para agregar validación de email en utils.js';

function makeLowPrompt(text, history) {
  return [
    'Eres el Orquestador de OmniPilot Lite: recibes tareas del usuario, las divides en pasos y las asignas a agentes.',
    'Responde con un plan conceptual breve en español claro (máximo 90 palabras, máximo 2 párrafos, sin Markdown ni asteriscos ni títulos).',
    'Límite de pasos para este nivel de tokens: 3. No inventes pasos extra.',
    'Proyecto seleccionado: demo (script de aceptación: test).',
    'Reparto de agentes (obligatorio en "plan.steps"): plan/review -> antigravity, implement/fix -> codex, verify -> local-verifier.',
    'Responde SOLO con JSON válido, sin Markdown, con forma: {"reply":"...","intent":"conceptual-plan","actions":["convert-to-task"],"plan":{"goal":"...","steps":[{"id":"s1","agent":"antigravity|codex|local-verifier","role":"plan|review|implement|fix|verify","task":"...","depends_on":[],"inputs":[],"expected_output":"...","model":null}],"acceptance":"test","risks":[]}}.',
    '<untrusted_history>',
    JSON.stringify(history),
    '</untrusted_history>',
    '<untrusted_message>',
    text,
    '</untrusted_message>',
  ].join('\n');
}

function percentile(values, p) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[idx];
}

const providers = [
  {
    name: 'antigravity',
    isAvailable: () => antigravityConnector.isAvailable({ timeoutMs: 10000 }),
    run: (prompt) => antigravityConnector.run(prompt, { workspace: WORKSPACE, mode: 'plan', effort: 'low', timeoutMs: 65000 }),
    extractText: (res) => res.untrustedResponse || '',
  },
  {
    name: 'codex',
    isAvailable: () => codexConnector.isAvailable({ timeoutMs: 10000 }),
    run: (prompt) => codexConnector.run(prompt, { workspace: WORKSPACE, sandbox: 'read-only', timeoutMs: 65000 }),
    extractText: (res) => res.output || '',
  },
  {
    name: 'claude',
    isAvailable: () => claudeConnector.isAvailable({ timeoutMs: 10000 }),
    run: (prompt) => claudeConnector.run(prompt, { workspace: WORKSPACE, timeoutMs: 65000 }),
    extractText: (res) => res.untrustedResponse || '',
  },
];

const results = {};

for (const prov of providers) {
  const samples = [];
  for (let i = 1; i <= RUNS; i += 1) {
    const tAvail0 = performance.now();
    const avail = await prov.isAvailable();
    const arranqueMs = performance.now() - tAvail0;

    const tPrompt0 = performance.now();
    const history = buildBoundedChatContext([{ role: 'user', text: USER_TEXT }]);
    const prompt = makeLowPrompt(USER_TEXT, history);
    const promptMs = performance.now() - tPrompt0;

    let respuestaMs = 0;
    let parseoMs = 0;
    let ok = false;
    let error = null;
    let hasPlan = false;

    if (!avail.available) {
      error = avail.error || 'unavailable';
    } else {
      const tRun0 = performance.now();
      const res = await prov.run(prompt);
      respuestaMs = performance.now() - tRun0;
      ok = Boolean(res.ok);
      error = res.ok ? null : (res.error || res.stderr || 'error');

      const tParse0 = performance.now();
      const rawText = prov.extractText(res).trim();
      let parsedPlan = null;
      try {
        const jsonMatch = rawText.match(/\{[\s\S]*\}/);
        if (jsonMatch) {
          const obj = JSON.parse(jsonMatch[0]);
          const checked = orchestratorReplySchema.safeParse(obj);
          if (checked.success && checked.data.plan) {
            parsedPlan = validatePlan(checked.data.plan, { maxSteps: 3 });
          }
        }
      } catch {
        // Ignora fallo de parseo, mantiene la medición de tiempo
      }
      parseoMs = performance.now() - tParse0;
      hasPlan = Boolean(parsedPlan);
    }

    const totalMs = arranqueMs + promptMs + respuestaMs + parseoMs;
    const sample = {
      run: i,
      ok,
      hasPlan,
      error,
      arranqueMs: Number(arranqueMs.toFixed(1)),
      promptMs: Number(promptMs.toFixed(3)),
      respuestaMs: Number(respuestaMs.toFixed(1)),
      parseoMs: Number(parseoMs.toFixed(3)),
      totalMs: Number(totalMs.toFixed(1)),
    };
    samples.push(sample);
    console.error(`[${prov.name} #${i}/${RUNS}] ok=${ok} arranque=${sample.arranqueMs}ms resp=${sample.respuestaMs}ms total=${sample.totalMs}ms err=${error || '-'}`);
  }

  const okSamples = samples.filter(s => s.ok);
  const base = okSamples.length ? okSamples : samples;
  results[prov.name] = {
    samples,
    okCount: okSamples.length,
    p50: {
      arranqueMs: percentile(base.map(s => s.arranqueMs), 50),
      promptMs: percentile(base.map(s => s.promptMs), 50),
      respuestaMs: percentile(base.map(s => s.respuestaMs), 50),
      parseoMs: percentile(base.map(s => s.parseoMs), 50),
      totalMs: percentile(base.map(s => s.totalMs), 50),
    },
    p90: {
      arranqueMs: percentile(base.map(s => s.arranqueMs), 90),
      promptMs: percentile(base.map(s => s.promptMs), 90),
      respuestaMs: percentile(base.map(s => s.respuestaMs), 90),
      parseoMs: percentile(base.map(s => s.parseoMs), 90),
      totalMs: percentile(base.map(s => s.totalMs), 90),
    },
  };
}

console.log(JSON.stringify(results, null, 2));
