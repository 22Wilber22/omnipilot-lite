import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runProcess } from './processRunner.js';

const DEFAULT_AVAILABLE_TIMEOUT_MS = 5000;
const DEFAULT_RUN_TIMEOUT_MS = 60000;
// Solo lectura: Claude puede leer y buscar dentro del directorio indicado, nunca escribir ni ejecutar.
export const CLAUDE_READ_TOOLS = 'Read,Grep,Glob';
// Escritura: mismas herramientas más Edit y Write, sin Bash. Solo se usa sobre la copia del run.
export const CLAUDE_WRITE_TOOLS = 'Read,Grep,Glob,Edit,Write';

// Conector del CLI de Claude Code en modo no interactivo.
// Herramientas: solo lectura (Read, Grep, Glob), limitadas a addDir. Sin Bash ni Edit.
// Los agentes que escriben código siguen siendo Codex.
const EFFORT_LEVELS = ['low', 'medium', 'high', 'xhigh', 'max'];

export function buildClaudeArgs({ prompt, model, addDir, sandbox = 'read-only', effort = null, maxBudgetUsd = null } = {}) {
  if (typeof prompt !== 'string' || !prompt.trim()) throw new Error('Prompt requerido');
  const tools = sandbox === 'workspace-write' ? CLAUDE_WRITE_TOOLS : CLAUDE_READ_TOOLS;
  const args = [
    '--tools', tools,
    '--allowedTools', tools,
    ...(sandbox === 'workspace-write' ? ['--permission-mode', 'acceptEdits'] : []),
    '--output-format', 'json',
    '--no-session-persistence',
  ];
  if (typeof model === 'string' && /^[a-zA-Z0-9._:/-]+$/.test(model.trim())) {
    args.push('--model', model.trim());
  }
  if (typeof addDir === 'string' && addDir.trim()) args.push('--add-dir', addDir.trim());
  if (EFFORT_LEVELS.includes(effort)) args.push('--effort', effort);
  // Tope real por llamada en dólares: lo aplica el propio CLI.
  if (Number.isFinite(maxBudgetUsd) && maxBudgetUsd > 0) args.push('--max-budget-usd', String(maxBudgetUsd));
  // El prompt va al final para que las opciones variádicas no lo absorban.
  args.push('-p', prompt.trim());
  return args;
}

export function parseClaudeOutput(stdout) {
  let parsed;
  try {
    parsed = JSON.parse(String(stdout ?? '').trim());
  } catch {
    return { text: '', error: 'Respuesta JSON inválida de Claude CLI' };
  }
  if (parsed?.subtype === 'error_max_budget_usd') {
    return { text: '', error: 'budget_exceeded', budgetExceeded: true };
  }
  if (parsed?.is_error || parsed?.subtype !== 'success' || typeof parsed?.result !== 'string') {
    return { text: '', error: 'Claude CLI devolvió un error' };
  }
  // Tokens consumidos: entrada + salida (sin contar lecturas de caché, que no son gasto nuevo).
  const u = parsed.usage ?? {};
  const totalTokens = (Number(u.input_tokens) || 0) + (Number(u.output_tokens) || 0);
  return { text: parsed.result, error: null, usage: { totalTokens } };
}

export function createClaudeConnector({ command = 'claude', runner = runProcess } = {}) {
  return {
    async isAvailable({ timeoutMs = DEFAULT_AVAILABLE_TIMEOUT_MS, signal } = {}) {
      const result = await runner({ command, args: ['--version'], timeoutMs, signal, maxOutput: 4096 });
      const available = result.code === 0 && !result.error && !result.timedOut && !result.cancelled;
      return {
        available,
        version: available ? result.stdout.trim() || null : null,
        error: available ? null : (result.error || result.stderr.trim() || `Exit ${result.code}`),
      };
    },

    async run(prompt, { workspace, model = null, sandbox = 'read-only', effort = null, maxBudgetUsd = null, timeoutMs = DEFAULT_RUN_TIMEOUT_MS, signal, maxOutput = 200000 } = {}) {
      const hasWorkspace = typeof workspace === 'string' && workspace.trim();
      if (sandbox === 'workspace-write' && !hasWorkspace) {
        return { ok: false, untrustedResponse: '', timedOut: false, cancelled: false, error: 'Escritura de Claude requiere copia de trabajo' };
      }
      // Sin workspace, Claude corre en un directorio vacío temporal: nunca ve el repo de OmniPilot.
      const emptyDir = hasWorkspace ? null : await mkdtemp(join(tmpdir(), 'omnipilot-claude-'));
      const cwd = hasWorkspace ? workspace.trim() : emptyDir;
      try {
        const args = buildClaudeArgs({ prompt, model, sandbox, effort, maxBudgetUsd, addDir: hasWorkspace ? cwd : null });
        const result = await runner({ command, args, cwd, timeoutMs, signal, maxOutput });
        if (result.timedOut || result.cancelled || result.error || result.code !== 0) {
          return {
            ok: false,
            untrustedResponse: '',
            timedOut: result.timedOut,
            cancelled: result.cancelled,
            error: result.error || result.stderr.trim() || `Exit ${result.code}`,
            stderr: result.stderr,
          };
        }
        const { text, error, budgetExceeded, usage } = parseClaudeOutput(result.stdout);
        if (error) return { ok: false, untrustedResponse: '', timedOut: false, cancelled: false, error, budgetExceeded: Boolean(budgetExceeded) };
        return { ok: true, untrustedResponse: text, usage, timedOut: false, cancelled: false, error: null };
      } finally {
        if (emptyDir) await rm(emptyDir, { recursive: true, force: true });
      }
    },
  };
}

export const claudeConnector = createClaudeConnector();
