import { afterEach, describe, expect, it } from 'vitest';
import { access, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createLocalProject, listLocalProjects } from '../src/projects/localProjects.js';

let tempDirs = [];

async function makeRoot() {
  const path = await mkdtemp(join(tmpdir(), 'omni-create-'));
  tempDirs.push(path);
  return path;
}

afterEach(async () => {
  await Promise.all(tempDirs.map(dir => rm(dir, { recursive: true, force: true })));
  tempDirs = [];
});

describe('createLocalProject', () => {
  it('crea carpeta con package.json y README y la deja lista para inspeccionar', async () => {
    const root = await makeRoot();
    const project = await createLocalProject({ projectsRoot: root, name: 'mi-app' });

    expect(project.projectPath).toBe('mi-app');
    expect(project.scripts).toContain('build');
    const pkg = JSON.parse(await readFile(join(root, 'mi-app', 'package.json'), 'utf8'));
    expect(pkg.name).toBe('mi-app');
    await expect(access(join(root, 'mi-app', 'README.md'))).resolves.toBeUndefined();

    const listed = await listLocalProjects({ projectsRoot: root });
    expect(listed.map(p => p.projectPath)).toContain('mi-app');
  });

  it('rechaza un proyecto que ya existe', async () => {
    const root = await makeRoot();
    await createLocalProject({ projectsRoot: root, name: 'mi-app' });
    await expect(createLocalProject({ projectsRoot: root, name: 'mi-app' }))
      .rejects.toThrow('Ya existe un proyecto llamado mi-app');
  });

  it.each(['', '../fuera', 'a/b', '.oculto', '-inicio', 'con espacio', 'punto.'])(
    'rechaza el nombre inválido %j',
    async (name) => {
      const root = await makeRoot();
      await expect(createLocalProject({ projectsRoot: root, name })).rejects.toThrow('Nombre de proyecto inválido');
    },
  );
});

describe('carpetas sin package.json', () => {
  it('se inspeccionan como noPackage y sin scripts', async () => {
    const { inspectLocalProject, setWorkspaceAreasProvider } = await import('../src/projects/localProjects.js');
    const root = await makeRoot();
    await mkdir(join(root, 'imagenes'));
    setWorkspaceAreasProvider(async () => [root]);
    try {
      const project = await inspectLocalProject({ projectPath: join(root, 'imagenes') });
      expect(project.noPackage).toBe(true);
      expect(project.scripts).toEqual([]);
    } finally {
      setWorkspaceAreasProvider(async () => []);
    }
  });

  it('valida la fuente sin prueba solo si no hay package.json', async () => {
    const { validateLocalProjectSource, setWorkspaceAreasProvider, NO_ACCEPTANCE } = await import('../src/projects/localProjects.js');
    const root = await makeRoot();
    await mkdir(join(root, 'docs'));
    await mkdir(join(root, 'con-codigo'));
    await writeFile(join(root, 'con-codigo', 'package.json'), '{"name":"x","scripts":{"build":"node -e 1"}}');
    setWorkspaceAreasProvider(async () => [root]);
    try {
      const ok = await validateLocalProjectSource({ projectPath: join(root, 'docs'), acceptanceScript: NO_ACCEPTANCE });
      expect(ok.acceptanceScript).toBe(NO_ACCEPTANCE);
      await expect(validateLocalProjectSource({ projectPath: join(root, 'con-codigo'), acceptanceScript: NO_ACCEPTANCE }))
        .rejects.toThrow(/tiene package.json/i);
    } finally {
      setWorkspaceAreasProvider(async () => []);
    }
  });
});
