import { afterEach, describe, expect, it } from 'vitest';
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  createLocalProject,
  inspectLocalProject,
  isBlockedHomePath,
  listWorkspaceFolders,
  setWorkspaceAreasProvider,
  validateWorkspaceArea,
} from '../src/projects/localProjects.js';

let tempDirs = [];

async function makeDir(prefix = 'omni-area-') {
  const path = await mkdtemp(join(tmpdir(), prefix));
  tempDirs.push(path);
  return path;
}

afterEach(async () => {
  setWorkspaceAreasProvider(async () => []);
  await Promise.all(tempDirs.map(dir => rm(dir, { recursive: true, force: true })));
  tempDirs = [];
});

describe('áreas de trabajo', () => {
  it('permite un proyecto con ruta absoluta dentro de un área agregada', async () => {
    const area = await makeDir();
    const project = join(area, 'mi-proyecto');
    await mkdir(project);
    await writeFile(join(project, 'package.json'), JSON.stringify({ name: 'mi-proyecto', scripts: { build: 'node -e 1' } }));
    setWorkspaceAreasProvider(async () => [area]);

    const inspected = await inspectLocalProject({ projectPath: project });
    expect(inspected.name).toBe('mi-proyecto');
    expect(inspected.scripts).toContain('build');
  });

  it('rechaza una carpeta fuera de las áreas agregadas', async () => {
    const area = await makeDir();
    const outside = await makeDir();
    await mkdir(join(outside, 'otro'));
    await writeFile(join(outside, 'otro', 'package.json'), '{}');
    setWorkspaceAreasProvider(async () => [area]);

    await expect(inspectLocalProject({ projectPath: join(outside, 'otro') }))
      .rejects.toThrow(/área de trabajo permitida/i);
  });

  it('lista áreas y subcarpetas, sin ocultas', async () => {
    const area = await makeDir();
    await mkdir(join(area, 'imagenes'));
    await mkdir(join(area, 'docs'));
    await mkdir(join(area, '.oculta'));
    setWorkspaceAreasProvider(async () => [area]);

    const top = await listWorkspaceFolders({});
    expect(top.folders.map(f => f.name)).toEqual([area.split('/').pop()]);

    const inside = await listWorkspaceFolders({ path: area });
    expect(inside.folders.map(f => f.name)).toEqual(['docs', 'imagenes']);
    expect(inside.parent).toBeNull();
  });

  it('no deja salir de un área con la ruta de listado', async () => {
    const area = await makeDir();
    setWorkspaceAreasProvider(async () => [area]);
    await expect(listWorkspaceFolders({ path: tmpdir() })).rejects.toThrow(/área de trabajo permitida/i);
  });

  it('rechaza áreas de sistema y enlaces simbólicos', async () => {
    await expect(validateWorkspaceArea('/System')).rejects.toThrow(/sistema/i);
    await expect(validateWorkspaceArea('relativa/carpeta')).rejects.toThrow(/absoluta/i);
    const real = await makeDir();
    const link = join(await makeDir(), 'enlace');
    await symlink(real, link);
    await expect(validateWorkspaceArea(link)).rejects.toThrow(/enlaces simbólicos/i);
  });

  it('bloquea carpetas sensibles de la cuenta del usuario', () => {
    expect(isBlockedHomePath('Library/Keychains')).toBe(true);
    expect(isBlockedHomePath('.ssh')).toBe(true);
    expect(isBlockedHomePath('Desktop/imagenes')).toBe(false);
  });

  it('crea un proyecto dentro de la carpeta elegida', async () => {
    const area = await makeDir();
    setWorkspaceAreasProvider(async () => [area]);
    const created = await createLocalProject({ name: 'nuevo-app', parentPath: area });
    expect(created.projectPath).toBe(join(await realpath(area), 'nuevo-app'));
  });
});
