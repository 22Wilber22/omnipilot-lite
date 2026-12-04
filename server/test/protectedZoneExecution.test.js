import { describe, it, expect } from 'vitest';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { executePlan } from '../src/orchestrator/planExecutor.js';
import { AGENT_REGISTRY } from '../src/orchestrator/router.js';
import { createUsageState } from '../src/metrics/usageTracker.js';
import { runProcess } from '../src/connectors/processRunner.js';

async function setup(fileToWrite) {
  const root = await mkdtemp(join(tmpdir(), 'omni-zone-'));
  const workspace = join(root, 'ws');
  await mkdir(join(workspace, 'server', 'src'), { recursive: true });
  await writeFile(join(workspace, 'server', 'src', 'index.js'), 'export {};\n');
  await writeFile(join(workspace, 'README.md'), '# base\n');
  const dir = join(root, 'run');
  await mkdir(dir, { recursive: true });
  const controller = new AbortController();
  const run = { id: 'r', goal: 'g', controller, memory: {}, usage: createUsageState() };
  const writer = {
    async run(_prompt, opts) {
      await writeFile(join(opts.workspace, fileToWrite), 'cambio\n');
      return { ok: true, output: 'hecho', usage: null };
    },
  };
  const plan = {
    goal: 'g', acceptance: 'build', risks: [],
    steps: [{ id: 's1', agent: 'codex', role: 'implement', task: 'cambiar', depends_on: [], inputs: [], expected_output: 'x' }],
  };
  const args = {
    run, dir, workspace, plan, codex: writer, antigravity: null, claude: null,
    runner: runProcess,
    logEvent: async () => {}, recordStep: async () => {}, assertNotCancelled: () => {}, assertWorkspaceSafe: async () => {},
    agentRegistry: AGENT_REGISTRY,
  };
  return { root, args };
}

describe('executePlan y zonas protegidas', () => {
  it('un paso que modifica server/src/index.js falla con zona_protegida', async () => {
    const { root, args } = await setup('server/src/index.js');
    try {
      await expect(executePlan(args)).rejects.toThrow(/zona_protegida/);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('un paso que modifica un archivo normal no falla por zona protegida', async () => {
    const { root, args } = await setup('README.md');
    try {
      await expect(executePlan(args)).resolves.not.toThrow();
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
