import { describe, it, expect, afterEach } from 'vitest';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRun, startRun } from '../src/orchestrator/orchestrator.js';
import { extractAntigravityFiles, writeAntigravityFiles } from '../src/orchestrator/planExecutor.js';
import { runProcess } from '../src/connectors/processRunner.js';

const validFiles = '### FILE: agy.txt\n<<<<<<< SEARCH\n=======\naplicado\n>>>>>>> REPLACE\n';

describe('bloques de reemplazo exacto de Antigravity', () => {
  const roots = [];

  afterEach(async () => {
    await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })));
  });

  it('extrae bloques de reemplazo', () => {
    expect(extractAntigravityFiles(validFiles)).toEqual([{ path: 'agy.txt', blocks: [{ search: '', replace: 'aplicado\n' }] }]);
  });

  it.each(['../escape', '.git/config', '/tmp/escape'])('rechaza rutas peligrosas', async path => {
    const root = await mkdtemp(join(process.cwd(), 'server/test/agy-files-'));
    roots.push(root);
    await expect(writeAntigravityFiles({ files: [{ path, blocks: [{ search: '', replace: 'x' }] }], workspace: root })).rejects.toThrow(/ruta insegura/i);
  });

  it('aplica un reemplazo único correcto', async () => {
    const root = await mkdtemp(join(process.cwd(), 'server/test/agy-files-'));
    roots.push(root);
    await writeFile(join(root, 'agy.txt'), 'antes\n');
    await writeAntigravityFiles({
      files: extractAntigravityFiles('### FILE: agy.txt\n<<<<<<< SEARCH\nantes\n=======\ndespués\n>>>>>>> REPLACE\n'),
      workspace: root,
    });
    expect(await readFile(join(root, 'agy.txt'), 'utf8')).toBe('después\n');
  });

  it('SEARCH inexistente falla sin escribir', async () => {
    const root = await mkdtemp(join(process.cwd(), 'server/test/agy-files-'));
    roots.push(root);
    await writeFile(join(root, 'agy.txt'), 'antes\n');
    await expect(writeAntigravityFiles({
      files: extractAntigravityFiles('### FILE: agy.txt\n<<<<<<< SEARCH\nausente\n=======\ndespués\n>>>>>>> REPLACE\n'),
      workspace: root,
    })).rejects.toThrow(/SEARCH no aparece.*bloque 1 de agy.txt/i);
    expect(await readFile(join(root, 'agy.txt'), 'utf8')).toBe('antes\n');
  });

  it('SEARCH duplicado falla sin escribir', async () => {
    const root = await mkdtemp(join(process.cwd(), 'server/test/agy-files-'));
    roots.push(root);
    await writeFile(join(root, 'agy.txt'), 'igual\nigual\n');
    await expect(writeAntigravityFiles({
      files: extractAntigravityFiles('### FILE: agy.txt\n<<<<<<< SEARCH\nigual\n=======\ndespués\n>>>>>>> REPLACE\n'),
      workspace: root,
    })).rejects.toThrow(/SEARCH aparece más de una vez.*bloque 1 de agy.txt/i);
    expect(await readFile(join(root, 'agy.txt'), 'utf8')).toBe('igual\nigual\n');
  });

  it('crea un archivo nuevo con SEARCH vacío', async () => {
    const root = await mkdtemp(join(process.cwd(), 'server/test/agy-files-'));
    roots.push(root);
    await writeAntigravityFiles({ files: extractAntigravityFiles(validFiles), workspace: root });
    expect(await readFile(join(root, 'agy.txt'), 'utf8')).toBe('aplicado\n');
  });

  it('usa los bloques devueltos por el escritor en un repo temporal de tests', async () => {
    const root = await mkdtemp(join(process.cwd(), 'server/test/agy-files-'));
    roots.push(root);
    const antigravity = {
      async run(prompt) {
        expect(prompt).toContain('### FILE: package.json');
        expect(prompt).toContain('"name": "demo"');
        expect(prompt).toContain('### FILE: <ruta relativa>');
        expect(prompt).toContain('BLOQUES DE REEMPLAZO EXACTO');
        expect(prompt).toContain('<<<<<<< SEARCH');
        return { ok: true, output: validFiles };
      },
    };
    const plan = {
      goal: 'Actualizar package.json y crear archivo completo',
      steps: [{ id: 's1', role: 'implement', agent: 'antigravity', task: 'Crear agy.txt', depends_on: [] }],
      acceptance: null,
    };
    const run = createRun('Actualizar package.json y crear agy.txt', 'codex', { type: 'template' }, {}, [], { executionPlan: plan });

    await startRun(run, root, { antigravity, runner: runProcess });

    expect(run.status).toBe('completed');
    expect(await readFile(join(root, run.id, 'project', 'agy.txt'), 'utf8')).toBe('aplicado\n');
  });

  it('incluye una ruta mencionada en task en el contexto de Antigravity', async () => {
    const root = await mkdtemp(join(process.cwd(), 'server/test/agy-files-'));
    roots.push(root);
    const antigravity = {
      async run(prompt) {
        expect(prompt).toContain('### FILE: task-only.js');
        return { ok: true, output: validFiles };
      },
    };
    const plan = {
      goal: 'Aplicar el cambio solicitado',
      steps: [{ id: 's1', role: 'implement', agent: 'antigravity', task: 'Editar task-only.js', depends_on: [] }],
      acceptance: null,
    };
    const run = createRun('Aplicar el cambio solicitado', 'codex', { type: 'template' }, {}, [], { executionPlan: plan });

    await startRun(run, root, { antigravity, runner: runProcess });

    expect(run.status).toBe('completed');
  });

  it('incluye una ruta mencionada en inputs en el contexto de Antigravity', async () => {
    const root = await mkdtemp(join(process.cwd(), 'server/test/agy-files-'));
    roots.push(root);
    const antigravity = {
      async run(prompt) {
        expect(prompt).toContain('### FILE: input-only.js');
        return { ok: true, output: validFiles };
      },
    };
    const plan = {
      goal: 'Aplicar el cambio solicitado',
      steps: [{ id: 's1', role: 'implement', agent: 'antigravity', task: 'Editar el archivo', inputs: ['input-only.js'], depends_on: [] }],
      acceptance: null,
    };
    const run = createRun('Aplicar el cambio solicitado', 'codex', { type: 'template' }, {}, [], { executionPlan: plan });

    await startRun(run, root, { antigravity, runner: runProcess });

    expect(run.status).toBe('completed');
  });

  it('usa el prompt normal de Codex tras fallar Antigravity', async () => {
    const root = await mkdtemp(join(process.cwd(), 'server/test/agy-files-'));
    roots.push(root);
    const antigravity = { async run() { return { ok: false, error: 'falló' }; } };
    const codex = {
      async run(prompt, { workspace }) {
        expect(prompt).not.toContain('No uses herramientas');
        expect(prompt).not.toContain('### FILE: <ruta relativa>');
        await writeFile(join(workspace, 'agy.txt'), 'respaldo\n');
        return { ok: true, output: 'hecho' };
      },
    };
    const plan = {
      goal: 'Crear agy.txt',
      steps: [{ id: 's1', role: 'implement', agent: 'antigravity', task: 'Crear agy.txt', depends_on: [] }],
      acceptance: null,
    };
    const run = createRun('Respaldo agy', 'codex', { type: 'template' }, {}, [], { executionPlan: plan });

    await startRun(run, root, { antigravity, codex, runner: runProcess });

    expect(run.status).toBe('completed');
    expect(await readFile(join(root, run.id, 'project', 'agy.txt'), 'utf8')).toBe('respaldo\n');
  });
});
