import { describe, it, expect } from 'vitest';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { executePlan } from '../src/orchestrator/planExecutor.js';
import { AGENT_REGISTRY } from '../src/orchestrator/router.js';
import { createUsageState } from '../src/metrics/usageTracker.js';
import { runProcess } from '../src/connectors/processRunner.js';

async function setup() {
  const root = await mkdtemp(join(tmpdir(), 'omni-empty-'));
  const workspace = join(root, 'ws');
  await mkdir(join(workspace, 'server', 'src'), { recursive: true });
  await writeFile(join(workspace, 'server', 'src', 'index.js'), 'export {};\n');
  await writeFile(join(workspace, 'README.md'), '# base\n');
  const dir = join(root, 'run');
  await mkdir(dir, { recursive: true });
  const controller = new AbortController();
  const run = { id: 'r', goal: 'g', controller, memory: {}, usage: createUsageState() };
  const events = [];
  // Antigravity responde SUCCESS con texto vacío y sin tocar archivos.
  const emptyAgent = {
    async run() {
      return { ok: true, status: 'SUCCESS', untrustedResponse: '', output: '', usage: null };
    },
  };
  const codex = {
    async run(_prompt, opts) {
      await writeFile(join(opts.workspace, 'README.md'), '# cambiado\n');
      return { ok: true, output: 'hecho', usage: null };
    },
  };
  const plan = {
    goal: 'g', acceptance: 'build', risks: [],
    steps: [{ id: 's1', agent: 'antigravity', role: 'implement', task: 'cambiar README', depends_on: [], inputs: [], expected_output: 'x' }],
  };
  const args = {
    run, dir, workspace, plan, codex, antigravity: emptyAgent, claude: null,
    runner: runProcess,
    logEvent: async (type, message, meta) => { events.push({ type, message, meta }); },
    recordStep: async () => {},
    assertNotCancelled: () => {},
    assertWorkspaceSafe: async () => {},
    agentRegistry: AGENT_REGISTRY,
  };
  return { root, workspace, args, events };
}

describe('respuesta vacía sin cambios activa el respaldo', () => {
  it('si Antigravity responde vacío sin editar, el paso lo hace el siguiente agente', async () => {
    const { root, workspace, args, events } = await setup();
    try {
      await executePlan(args);
      expect(await readFile(join(workspace, 'README.md'), 'utf8')).toBe('# cambiado\n');
      expect(events.some(e => e.type === 'agent.fallback' && /respuesta vacía/.test(e.message))).toBe(true);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
