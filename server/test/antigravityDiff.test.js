import { describe, it, expect, afterEach } from 'vitest';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { createRun, startRun } from '../src/orchestrator/orchestrator.js';
import { extractUnifiedDiff, validateUnifiedDiff } from '../src/orchestrator/planExecutor.js';
import { runProcess } from '../src/connectors/processRunner.js';

const validDiff = `diff --git a/agy.txt b/agy.txt
new file mode 100644
index 0000000..41b9d2e
--- /dev/null
+++ b/agy.txt
@@ -0,0 +1 @@
+aplicado
`;

describe('parches de Antigravity', () => {
  const roots = [];

  afterEach(async () => {
    await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })));
  });

  it('extrae solo el bloque diff', () => {
    expect(extractUnifiedDiff(`texto\n\`\`\`diff\n${validDiff}\`\`\`\ntexto`)).toBe(validDiff);
  });

  it.each([
    'diff --git a/../escape b/../escape\n--- a/../escape\n+++ b/../escape\n',
    'diff --git a/.git/config b/.git/config\n--- a/.git/config\n+++ b/.git/config\n',
    'diff --git a//tmp/escape b//tmp/escape\n--- a//tmp/escape\n+++ b//tmp/escape\n',
  ])('rechaza rutas peligrosas', patch => {
    expect(() => validateUnifiedDiff(patch)).toThrow(/ruta insegura/i);
  });

  it('aplica un diff válido devuelto por el escritor en un repo temporal de tests', async () => {
    const root = await mkdtemp(join(process.cwd(), 'server/test/agy-diff-'));
    roots.push(root);
    const antigravity = {
      async run(prompt) {
        expect(prompt).toContain('Responde SOLO con un bloque ```diff');
        return { ok: true, output: `\`\`\`diff\n${validDiff}\`\`\`` };
      },
    };
    const plan = {
      goal: 'Crear archivo con parche',
      steps: [{ id: 's1', role: 'implement', agent: 'antigravity', task: 'Crear agy.txt', depends_on: [] }],
      acceptance: null,
    };
    const run = createRun('Parche agy', 'codex', { type: 'template' }, {}, [], { executionPlan: plan });

    await startRun(run, root, { antigravity, runner: runProcess });

    expect(run.status).toBe('completed');
    expect(await readFile(join(root, run.id, 'project', 'agy.txt'), 'utf8')).toBe('aplicado\n');
  });
});
