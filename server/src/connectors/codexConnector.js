import { homedir } from 'node:os';
import { join } from 'node:path';
import { runProcess } from './processRunner.js';
import { extractUsageFromEvents } from '../metrics/usageTracker.js';

const ALLOWED_SANDBOX_MODES = new Set(['read-only', 'workspace-write', 'danger-full-access']);
const DEFAULT_SANDBOX = 'read-only';
const DEFAULT_AVAILABLE_TIMEOUT_MS = 5000;
const DEFAULT_RUN_TIMEOUT_MS = 60000;

function parseJsonLines(stdout) {
  const events = [];
  for (const line of stdout.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      events.push(JSON.parse(trimmed));
    } catch {
      // Ignore non-JSON lines; raw stdout remains available in the result.
    }
  }
  return events;
}

function extractOutput(events, stdout) {
  for (let i = events.length - 1; i >= 0; i -= 1) {
    const item = events[i];
    if (typeof item?.text === 'string' && item.text.trim()) return item.text.trim();
    if (typeof item?.message === 'string' && item.message.trim()) return item.message.trim();
    if (typeof item?.item?.text === 'string' && item.item.text.trim()) return item.item.text.trim();
  }
  return stdout.trim();
}

// Esfuerzo de razonamiento verificado con la CLI: low, medium, high (clave model_reasoning_effort).
const CODEX_EFFORTS = new Set(['low', 'medium', 'high']);

export function buildCodexArgs({ workspace, sandbox = DEFAULT_SANDBOX, prompt, model, effort = null }) {
  if (typeof workspace !== 'string' || !workspace.trim()) throw new Error('Workspace requerido');
  if (!ALLOWED_SANDBOX_MODES.has(sandbox)) throw new Error('Modo sandbox inválido');
  if (typeof prompt !== 'string' || !prompt.trim()) throw new Error('Prompt requerido');
  const args = [
    '--ask-for-approval', 'never',
    'exec',
    '--cd', workspace.trim(),
    '--sandbox', sandbox,
    '--ephemeral',
    '--json',
  ];
  if (typeof model === 'string' && /^[a-zA-Z0-9._:/-]+$/.test(model.trim())) {
    args.push('--model', model.trim());
  }
  if (CODEX_EFFORTS.has(effort)) args.push('-c', `model_reasoning_effort=${effort}`);
  // Tier fijo: el modo rápido (priority) cambia costo y velocidad; OmniPilot siempre usa el tier estándar.
  args.push('-c', 'service_tier=default');
  args.push(prompt.trim());
  return args;
}

export function createCodexConnector({ command = 'codex', runner = runProcess, codexHome = null } = {}) {
  const safeHome = typeof codexHome === 'string' && codexHome.trim() ? codexHome.trim() : null;
  const env = safeHome ? { CODEX_HOME: safeHome } : undefined;

  return {
    async isAvailable({ timeoutMs = DEFAULT_AVAILABLE_TIMEOUT_MS, signal } = {}) {
      const result = await runner({ command, args: ['--version'], env, timeoutMs, signal, maxOutput: 4096 });
      const versionOk = result.code === 0 && !result.error && !result.timedOut && !result.cancelled;
      if (!versionOk) {
        return {
          available: false,
          version: null,
          error: result.error || result.stderr.trim() || `Exit ${result.code}`,
        };
      }
      if (safeHome) {
        const authRes = await runner({ command, args: ['login', 'status'], env, timeoutMs, signal, maxOutput: 4096 });
        const authOut = `${authRes.stdout || ''}\n${authRes.stderr || ''}`;
        const loggedIn = authRes.code === 0 && !authRes.error && !/not logged in/i.test(authOut);
        if (!loggedIn) {
          return {
            available: false,
            version: result.stdout.trim() || null,
            error: 'Cuenta secundaria de Codex sin sesión iniciada',
          };
        }
      }
      return {
        available: true,
        version: result.stdout.trim() || null,
        error: null,
      };
    },

    async run(task, context = {}) {
      const prompt = typeof task === 'string' ? task : task?.prompt;
      const {
        workspace,
        sandbox = DEFAULT_SANDBOX,
        model,
        effort = null,
        timeoutMs = DEFAULT_RUN_TIMEOUT_MS,
        signal,
        maxOutput = 200000,
      } = context;
      const args = buildCodexArgs({ workspace, sandbox, prompt, model, effort });
      const result = await runner({ command, args, cwd: workspace.trim(), env, timeoutMs, signal, maxOutput });
      const events = parseJsonLines(result.stdout);
      const usage = extractUsageFromEvents(events);
      const ok = result.code === 0 && !result.error && !result.timedOut && !result.cancelled;
      return {
        ok,
        code: result.code,
        output: extractOutput(events, result.stdout),
        events,
        usage,
        stdout: result.stdout,
        stderr: result.stderr,
        ms: result.ms,
        timedOut: result.timedOut,
        cancelled: result.cancelled,
        truncated: result.truncated,
        error: result.error,
      };
    },
  };
}

export const codexConnector = createCodexConnector();
export const codex2Connector = createCodexConnector({
  codexHome: process.env.OMNI_CODEX_2_HOME || join(homedir(), '.codex-2'),
});
