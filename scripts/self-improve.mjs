#!/usr/bin/env node
// Bucle de auto-mejora de OmniPilot sobre copias. Nunca mergea ni toca el repo original.
// Uso: node scripts/self-improve.mjs --tasks <tareas.json> [--max-attempts 2] [--dry-run]
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { evaluateCandidate, changedFilesFromPatch, scanPatchForSecrets, containsSecretPattern, reviewVerdictFromText } from '../server/src/selfimprove/gate.js';
import { isProtectedPath } from '../server/src/security/protectedPaths.js';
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
  // Mismo directorio que usa la API al arrancar desde la raíz del repo (workspaces/ relativo al cwd).
  workspacesDir: arg('workspaces', join(repoRoot, 'workspaces')),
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
    signal: AbortSignal.timeout(60 * 1000),
  });
  if (!res.ok) throw new Error(`${method} ${path} → ${res.status}: ${(await res.text()).slice(0, 300)}`);
  return text ? res.text() : res.json();
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

// Copias creadas en el intento actual; se borran aunque el intento falle antes de devolver resultado.
const createdCopies = [];

async function cloneCopy(name) {
  const dest = join(config.projectsRoot, name);
  await mkdir(config.projectsRoot, { recursive: true });
  createdCopies.push(dest);
  await exec('git', ['clone', '--quiet', '--local', repoRoot, dest]);
  // La copia no debe poder empujar al repo fuente.
  await exec('git', ['-C', dest, 'remote', 'remove', 'origin']);
  return dest;
}

// Quita rutas del usuario y líneas con patrones de secreto antes de guardar o reenviar la salida de pruebas.
function sanitizeOutput(text) {
  return String(text)
    .split(homedir()).join('~')
    .split('\n')
    .filter(line => !containsSecretPattern(line))
    .slice(-12)
    .join('\n')
    .slice(-400);
}

// Aplica el parche a la copia limpia y corre pruebas y build dentro de ella.
// Sin parche aplicado las pruebas validarían código sin cambios, por eso el parche va primero.
// Las dependencias se enlazan desde el repo original (sin instalar).
async function runChecks(copy, patchFile) {
  try {
    await exec('git', ['-C', copy, 'apply', '--whitespace=nowarn', patchFile]);
  } catch (err) {
    return { passed: false, text: `no se pudo aplicar el parche a la copia: ${sanitizeOutput(err.stderr || err.message)}` };
  }
  try {
    await symlink(join(repoRoot, 'node_modules'), join(copy, 'node_modules'));
  } catch (err) {
    if (err.code !== 'EEXIST') throw err;
  }
  for (const script of ['test', 'build']) {
    try {
      await exec('npm', ['run', script, ...(script === 'test' ? ['--', '--run'] : [])], { cwd: copy, timeout: 10 * 60 * 1000, maxBuffer: 20 * 1024 * 1024 });
    } catch (err) {
      const output = `${err.stdout || ''}\n${err.stderr || ''}`.trim() || err.message || `señal ${err.signal ?? 'desconocida'}`;
      return { passed: false, text: `${script} falló (código ${err.code ?? err.signal ?? '?'}): ${sanitizeOutput(output)}` };
    }
  }
  return { passed: true, text: '' };
}

// Tokens por proveedor del run (la API ya los acumula en run.usage). Sin run, devuelve null.
function tokensByProvider(run) {
  const usage = run?.usage;
  if (!usage) return null;
  const out = {};
  let total = 0;
  for (const name of ['codex', 'antigravity', 'claude']) {
    const raw = usage[name]?.tokens;
    // null = el proveedor no reportó tokens; no es lo mismo que 0.
    const value = raw === null || raw === undefined || !Number.isFinite(Number(raw)) ? null : Number(raw);
    out[name] = value;
    total += value ?? 0;
  }
  out.total = total;
  return out;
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
      { id: 's1', agent: 'codex', role: 'implement', task: goal.slice(0, 600), depends_on: [], inputs: [], expected_output: 'cambio mínimo en los archivos indicados' },
      { id: 's2', agent: 'antigravity', role: 'review', task: 'Revisa solo lectura el diff completo (git diff HEAD, incluye cambios en stage) contra la meta; no toques otros archivos. No ejecutes pruebas ni build: el verificador los corre aparte; no reportes fallos del entorno. Mira el texto que ve el usuario: símbolos duplicados (p. ej. "$" antes de una función que ya pone la unidad), NaN o undefined. Primera línea: "VEREDICTO: APROBADO" o "VEREDICTO: CORREGIR". Si CORREGIR, segunda línea: "DEFECTO: <qué arreglar en una frase>".', depends_on: ['s1'], inputs: [], expected_output: 'línea VEREDICTO, y línea DEFECTO solo si es CORREGIR' },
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
  const reviewIds = (plan.steps || []).filter(step => step.role === 'review').map(step => step.id);
  // El ejecutor no rellena run.error: el motivo real está en el último evento de error o paso fallido.
  const lastFailure = [...(run.events || [])].reverse().find(e => e.type === 'error' || e.type === 'step.failed');
  const failure = lastFailure?.message ? sanitizeOutput(lastFailure.message) : '';
  return { name, copy, run, patch, reviewIds, failure };
}

// Lee el veredicto de los pasos de revisión desde el artefacto del paso (ID real del plan, p. ej. "s2").
// La evidencia de la API usa números de paso, no los IDs del plan, por eso no se usa aquí.
// Si hay un CORREGIR o un paso sin veredicto válido, el resultado no es APROBADO.
async function readReview(runId, reviewIds) {
  if (reviewIds.length === 0) return { present: false, verdict: null, text: "" };
  const safeId = /^[a-zA-Z0-9_-]{1,40}$/;
  if (!/^[a-zA-Z0-9-]{8,64}$/.test(String(runId))) return { present: true, verdict: null, text: "id de run inválido" };
  const texts = [];
  const verdicts = [];
  for (const id of reviewIds) {
    if (!safeId.test(String(id))) return { present: true, verdict: null, text: "id de paso inválido" };
    try {
      const artifact = JSON.parse(await readFile(join(config.workspacesDir, runId, "steps", `${id}.json`), "utf8"));
      if (artifact.role !== "review" || artifact.status !== "completed") {
        return { present: true, verdict: null, text: `el paso ${id} no es una revisión completada` };
      }
      const summary = sanitizeOutput(artifact.summary || "");
      texts.push(summary);
      verdicts.push(reviewVerdictFromText(summary));
    } catch {
      return { present: true, verdict: null, text: `no se pudo leer el artefacto de la revisión (${id})` };
    }
  }
  const verdict = verdicts.includes("CORREGIR") ? "CORREGIR" : verdicts.every(v => v === "APROBADO") ? "APROBADO" : null;
  // Filtra líneas con secretos dentro de cada revisión, para no borrar líneas de otra.
  const text = texts
    .map(t => t.split("\n").filter(line => !containsSecretPattern(line)).join(" "))
    .join(" | ")
    .split(homedir()).join("~")
    .slice(0, 300);
  return { present: true, verdict, text };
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
      result = { name: null, patch: '', run: null, error: sanitizeOutput(err.message) };
    }
    if (config.dryRun) {
      records.push({ attempt, goal: result.goal, dryRun: true });
      break;
    }
    const patchFile = join(config.outDir, `${task.id}-${attempt}.diff`);
    const secretHits = scanPatchForSecrets(result.patch || '').length;
    await mkdir(config.outDir, { recursive: true });
    if (secretHits === 0) await writeFile(patchFile, result.patch || '', { mode: 0o600 });
    const changedFiles = changedFilesFromPatch(result.patch || '');
    const errorText = sanitizeOutput([
      result.error,
      result.run?.error,
      result.failure,
      result.run?.summary,
      secretHits > 0 ? 'parche no guardado: contiene secretos' : '',
    ].filter(Boolean).join('\n'));
    // Las pruebas solo corren si hay un cambio completado y no hay secretos ni zonas protegidas.
    let checks = { passed: false, text: 'pruebas no ejecutadas' };
    const protectedHits = changedFiles.filter(isProtectedPath);
    if (result.run?.status === 'completed' && result.copy && changedFiles.length > 0 && secretHits === 0 && protectedHits.length === 0) {
      try {
        checks = await runChecks(result.copy, patchFile);
      } catch (err) {
        checks = { passed: false, text: `error al correr las pruebas: ${sanitizeOutput(err.message)}` };
      }
    }
    // La revisión solo cuenta si el run terminó; si no, el intento ya se rechaza o reintenta por runCompleted.
    const review = result.run?.status === 'completed' && result.reviewIds
      ? await readReview(result.run.id, result.reviewIds)
      : { present: false, verdict: null, text: '' };
    const verdict = evaluateCandidate({
      changedFiles,
      runCompleted: result.run?.status === 'completed',
      errorText,
      attempt,
      maxAttempts: config.maxAttempts,
      secretHits,
      testsPassed: checks.passed,
      testErrorText: checks.text,
      review,
    });
    const record = { task: task.id, attempt, runId: result.run?.id ?? null, status: result.run?.status ?? null, changedFiles, testsPassed: checks.passed, reviewVerdict: review.verdict, verdict, patchFile: secretHits === 0 ? patchFile : null, tokens: tokensByProvider(result.run) };
    records.push(record);
    for (const copy of createdCopies.splice(0)) await rm(copy, { recursive: true, force: true }).catch(() => {});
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
  // Antes de clonar nada: la API local debe responder con el token; así no quedan copias huérfanas.
  if (!config.dryRun) {
    try {
      await api('GET', '/api/settings');
    } catch (err) {
      console.error(`La API local no responde con el token: ${sanitizeOutput(err.message)}`);
      process.exit(1);
    }
  }
  // El id se usa en nombres de carpeta y archivo: solo caracteres seguros, sin rutas.
  const badTask = tasks.find(task => !/^[a-zA-Z0-9_-]{1,40}$/.test(String(task.id ?? '')));
  if (badTask) {
    console.error(`id de tarea inválido: "${String(badTask.id).slice(0, 40)}" (solo letras, números, - y _)`);
    process.exit(1);
  }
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
