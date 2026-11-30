#!/usr/bin/env node
// Bucle de auto-mejora de OmniPilot sobre copias. Nunca mergea ni toca el repo original.
// Uso: node scripts/self-improve.mjs --tasks <tareas.json> [--max-attempts 2] [--dry-run]
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { evaluateCandidate, changedFilesFromPatch, scanPatchForSecrets } from '../server/src/selfimprove/gate.js';
import { appendLedger, loadLedgerKey, verifyLedgerText } from '../server/src/selfimprove/ledger.js';

const exec = promisify(execFile);
const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FINAL = new Set(['completed', 'failed', 'cancelled', 'baseline_failed', 'acceptance_manifest_changed']);

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] !== undefined ? process.argv[i + 1] : fallback;
}

const config = {
  tasksFile: arg('tasks', null),
  maxAttempts: Number(arg('max-attempts', 2)),
  api: arg('api', 'http://127.0.0.1:4317'),
  projectsRoot: arg('projects-root', join(homedir(), 'OmniPilotProjects')),
  outDir: arg('out', join(repoRoot, 'reports', 'self-improve')),
  tokenFile: join(homedir(), '.omnipilot', 'token'),
  dryRun: process.argv.includes('--dry-run'),
};

async function token() {
  if (process.env.OMNIPILOT_TOKEN) return process.env.OMNIPILOT_TOKEN.trim();
  return (await readFile(config.tokenFile, 'utf8')).trim();
}

async function api(method, path, body, { text = false } = {}) {
  const res = await fetch(`${config.api}${path}`, {
    method,
    headers: { 'X-Omni-Token': await token(), ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) throw new Error(`${method} ${path} → ${res.status}: ${(await res.text()).slice(0, 300)}`);
  return text ? res.text() : res.json();
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

async function cloneCopy(name) {
  const dest = join(config.projectsRoot, name);
  await mkdir(config.projectsRoot, { recursive: true });
  await exec('git', ['clone', '--quiet', '--local', repoRoot, dest]);
  return dest;
}

async function waitForRun(runId, timeoutMs = 25 * 60 * 1000) {
  const started = Date.now();
  for (;;) {
    const run = await api('GET', `/api/runs/${runId}`);
    if (FINAL.has(run.status)) return run;
    if (Date.now() - started > timeoutMs) throw new Error(`tiempo agotado esperando el run ${runId}`);
    await sleep(5000);
  }
}

async function attemptTask(task, attempt, feedback) {
  const name = `self-improve-${task.id}-${attempt}-${Date.now()}`;
  const goal = feedback ? `${task.goal}\nCorrige lo siguiente de un intento anterior: ${feedback}` : task.goal;
  if (config.dryRun) {
    return { name, goal, dryRun: true };
  }
  const copy = await cloneCopy(name);
  const conv = await api('POST', '/api/conversations', {
    projectConfig: { sourceType: 'local-project', projectPath: name, acceptanceScript: task.acceptance || 'build' },
  });
  // Plan explícito: pasa por el ejecutor real (implementación, revisión y verificación fija).
  const plan = task.plan ?? {
    goal: goal.slice(0, 200),
    acceptance: task.acceptance || 'build',
    risks: [],
    steps: [
      { id: 's1', agent: 'antigravity', role: 'implement', task: goal.slice(0, 600), depends_on: [], inputs: [], expected_output: 'cambio mínimo en los archivos indicados' },
      { id: 's2', agent: 'antigravity', role: 'review', task: 'Revisa solo lectura que el cambio cumpla la meta y no toque otros archivos.', depends_on: ['s1'], inputs: [], expected_output: 'veredicto breve' },
      { id: 's3', agent: 'local-verifier', role: 'verify', task: 'Ejecutar la prueba de aceptación permitida.', depends_on: ['s2'], inputs: [], expected_output: 'resultado' },
    ],
  };
  const { run: created } = await api('POST', `/api/conversations/${conv.id}/convert-to-task`, { goal: goal.slice(0, 1200), plan });
  if (!created?.id) return { name, copy, run: null, error: 'el ejecutor no creó el run' };
  await api('POST', `/api/runs/${created.id}/approve`, {});
  const run = await waitForRun(created.id);
  let patch = '';
  try {
    patch = await api('GET', `/api/runs/${run.id}/patch`, null, { text: true });
  } catch {
    patch = '';
  }
  return { name, copy, run, patch };
}

async function runTask(task) {
  const records = [];
  let feedback = '';
  for (let attempt = 1; attempt <= config.maxAttempts; attempt += 1) {
    let result;
    try {
      result = await attemptTask(task, attempt, feedback);
    } catch (err) {
      // Un error de API no detiene el bucle: se registra como intento fallido y se reintenta si quedan intentos.
      result = { name: null, patch: '', run: null, error: err.message };
    }
    if (config.dryRun) {
      records.push({ attempt, goal: result.goal, dryRun: true });
      break;
    }
    const patchFile = join(config.outDir, `${task.id}-${attempt}.diff`);
    await mkdir(config.outDir, { recursive: true });
    await writeFile(patchFile, result.patch || '', { mode: 0o600 });
    const changedFiles = changedFilesFromPatch(result.patch || '');
    const errorText = result.error || result.run?.error || result.run?.summary || '';
    const secretHits = scanPatchForSecrets(result.patch || '').length;
    const verdict = evaluateCandidate({
      changedFiles,
      runCompleted: result.run?.status === 'completed',
      errorText,
      attempt,
      maxAttempts: config.maxAttempts,
      secretHits,
    });
    const record = { task: task.id, attempt, runId: result.run?.id ?? null, status: result.run?.status ?? null, changedFiles, verdict, patchFile };
    records.push(record);
    await mkdir(config.outDir, { recursive: true });
    await appendLedger(join(config.outDir, 'ledger.jsonl'), record);
    if (verdict.decision !== 'retry') break;
    feedback = errorText || verdict.reasons.join('; ');
  }
  return { task: task.id, records };
}

async function main() {
  if (!config.tasksFile) {
    console.error('Falta --tasks <archivo.json>');
    process.exit(1);
  }
  const tasks = JSON.parse(await readFile(config.tasksFile, 'utf8'));
  const report = [];
  for (const task of tasks) {
    console.log(`→ tarea ${task.id}`);
    report.push(await runTask(task));
  }
  await mkdir(config.outDir, { recursive: true });
  const out = join(config.outDir, `report-${Date.now()}.json`);
  await writeFile(out, JSON.stringify(report, null, 2), { mode: 0o600 });
  const ledgerKey = await loadLedgerKey();
  const ledgerCheck = verifyLedgerText(await readFile(join(config.outDir, 'ledger.jsonl'), 'utf8').catch(() => ''), { key: ledgerKey });
  console.log(`Registro: ${ledgerCheck.ok ? `íntegro (${ledgerCheck.count} entradas)` : `ALTERADO en la línea ${ledgerCheck.brokenAt}`}`);
  console.log(`Reporte: ${out}`);
  console.log('Nada se ha unido a main. Revisa los diffs antes de cualquier merge.');
}

main().catch(err => {
  console.error(err.message);
  process.exit(1);
});
