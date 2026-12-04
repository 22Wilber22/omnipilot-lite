import { cp, lstat, mkdir, readFile, readdir, realpath, rename, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { homedir } from 'node:os';
import { basename, dirname, isAbsolute, join, relative, resolve, win32 } from 'node:path';
import { redact } from '../security/runArtifacts.js';
import { containsSecretPattern } from '../selfimprove/gate.js';

export const ALLOWED_ACCEPTANCE_SCRIPTS = Object.freeze([
  'test',
  'test:unit',
  'test:integration',
  'lint',
  'check',
  'build',
]);
const ALLOWED_SCRIPTS_SET = new Set(ALLOWED_ACCEPTANCE_SCRIPTS);
const SAFE_SCRIPT_NAME_RE = /^[a-z0-9:_-]{1,40}$/;

function sha256(text) {
  return createHash('sha256').update(String(text), 'utf8').digest('hex');
}

export function isAllowedAcceptanceScript(name) {
  return typeof name === 'string' && SAFE_SCRIPT_NAME_RE.test(name) && ALLOWED_SCRIPTS_SET.has(name);
}

const EXCLUDED_DIRECTORIES = new Set(['node_modules', '.git', '.aws', '.ssh']);
const EXCLUDED_FILES = new Set([
  '.npmrc',
  '.pypirc',
  'credentials',
  'credentials.json',
  'id_dsa',
  'id_ecdsa',
  'id_ed25519',
  'id_rsa',
  'secrets.json',
]);
const SECRET_EXTENSIONS = new Set(['.key', '.p12', '.pem', '.pfx']);
const MAX_PROJECT_CONTEXT_BYTES = 4 * 1024;

function contextFileName(projectName) {
  const name = basename(String(projectName || '').trim());
  if (!/^[a-zA-Z0-9._-]{1,120}$/.test(name)) throw new Error('Nombre de proyecto inválido para contexto');
  return `${name}.md`;
}

function projectContextRoot(contextRoot) {
  return contextRoot || join(homedir(), '.omnipilot', 'context');
}

function recentChanges(text) {
  return String(text || '').split('\n').filter(line => line.startsWith('- '));
}

function fitProjectContext(header, changes) {
  let result = `${header}\nCambios recientes:\n${changes.join('\n')}\n`;
  while (changes.length > 1 && Buffer.byteLength(result, 'utf8') > MAX_PROJECT_CONTEXT_BYTES) {
    changes.shift();
    result = `${header}\nCambios recientes:\n${changes.join('\n')}\n`;
  }
  return Buffer.byteLength(result, 'utf8') <= MAX_PROJECT_CONTEXT_BYTES
    ? result
    : `${header}\nCambios recientes:\n`;
}

export async function readProjectContext({ projectName, contextRoot } = {}) {
  const target = join(projectContextRoot(contextRoot), contextFileName(projectName));
  try {
    return await readFile(target, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return '';
    throw error;
  }
}

export async function updateProjectContext({ projectName, projectDir, goal, files = [], contextRoot } = {}) {
  const folders = (await readdir(projectDir, { withFileTypes: true }))
    .filter(entry => entry.isDirectory() && !entry.name.startsWith('.') && !isExcludedProjectPath(entry.name))
    .map(entry => entry.name)
    .sort((a, b) => a.localeCompare(b, 'es'));
  const hasPackage = await hasPackageJson(projectDir);
  const packageInfo = hasPackage ? await readPackage(projectDir) : { name: basename(projectDir), scripts: {} };
  const header = [
    `# Contexto: ${contextFileName(projectName).slice(0, -3)}`,
    `Carpetas: ${folders.length ? folders.map(folder => `\`${folder}\``).join(', ') : 'ninguna'}`,
    `Scripts: ${Object.keys(packageInfo.scripts).sort().join(', ') || 'ninguno'}`,
  ].join('\n');
  const previous = await readProjectContext({ projectName, contextRoot });
  const changedFiles = [...new Set(files)].filter(file => typeof file === 'string' && !isExcludedProjectPath(file));
  const objective = redact(String(goal || '').replace(/\s+/g, ' ').trim()).slice(0, 300);
  const change = `- ${new Date().toISOString().slice(0, 10)} | ${changedFiles.map(file => `\`${file}\``).join(', ') || 'sin archivos'} | ${objective}`;
  const summary = fitProjectContext(header, [...recentChanges(previous), change]);
  if (summary.split('\n').some(containsSecretPattern)) throw new Error('El contexto de proyecto contiene un posible secreto');

  const root = projectContextRoot(contextRoot);
  await mkdir(root, { recursive: true, mode: 0o700 });
  const target = join(root, contextFileName(projectName));
  const temp = `${target}.tmp`;
  await writeFile(temp, summary, { mode: 0o600 });
  await rename(temp, target);
  return summary;
}

function isOutside(root, target) {
  const rel = relative(root, target);
  return !rel || rel.startsWith('..') || isAbsolute(rel);
}

export function isExcludedProjectPath(relativePath) {
  if (!relativePath) return false;
  const parts = relativePath.split(/[\\/]+/);
  const name = parts.at(-1);
  const lowerName = name.toLowerCase();
  return parts.some(part => EXCLUDED_DIRECTORIES.has(part.toLowerCase()))
    || EXCLUDED_FILES.has(lowerName)
    || lowerName === '.env'
    || lowerName.startsWith('.env.')
    || [...SECRET_EXTENSIONS].some(extension => lowerName.endsWith(extension));
}

export function normalizeProjectPath(projectPath) {
  if (typeof projectPath !== 'string' || !projectPath.trim()) throw new Error('projectPath requerido');
  const value = projectPath.trim();
  const parts = value.split(/[\\/]+/);
  if (isAbsolute(value) || win32.isAbsolute(value) || parts.includes('..')) {
    throw new Error('projectPath fuera de PROJECTS_ROOT');
  }
  return value;
}

export async function resolveProjectsRoot(configuredRoot = process.env.PROJECTS_ROOT) {
  const input = configuredRoot?.trim() || join(homedir(), 'OmniPilotProjects');
  const expanded = input === '~' || input.startsWith('~/')
    ? join(homedir(), input.slice(2))
    : input;
  const path = resolve(expanded);
  try {
    const stats = await lstat(path);
    if (stats.isSymbolicLink()) throw new Error('PROJECTS_ROOT no puede ser un symlink');
    if (!stats.isDirectory()) throw new Error('PROJECTS_ROOT debe ser una carpeta');
    return await realpath(path);
  } catch (error) {
    if (error.code === 'ENOENT') throw new Error(`PROJECTS_ROOT no existe: ${path}`);
    throw error;
  }
}

async function rejectIncludedSymlinks(root, current = root) {
  for (const entry of await readdir(current, { withFileTypes: true })) {
    const path = join(current, entry.name);
    const rel = relative(root, path);
    if (isExcludedProjectPath(rel)) continue;
    const stats = await lstat(path);
    if (stats.isSymbolicLink()) throw new Error(`Symlink no permitido en proyecto: ${rel}`);
    if (stats.isDirectory()) await rejectIncludedSymlinks(root, path);
  }
}

// Áreas de trabajo: carpetas que el usuario agregó en Ajustes. Se validan cada vez que se usan.
const SYSTEM_PATH_PREFIXES = ['/System', '/Library', '/usr', '/bin', '/sbin', '/etc', '/private/etc', '/dev', '/cores', '/opt', '/Applications'];
const BLOCKED_HOME_NAMES = new Set(['library', '.ssh', '.aws', '.gnupg', '.omnipilot', '.trash', '.npm', '.docker', '.kube', '.config']);
let workspaceAreasProvider = async () => [];

export function setWorkspaceAreasProvider(provider) {
  workspaceAreasProvider = provider;
}

function isInsideDir(base, target) {
  return target === base || target.startsWith(base.endsWith('/') ? base : `${base}/`);
}

export function isBlockedHomePath(relativePath) {
  const parts = String(relativePath).split(/[\\/]+/).filter(Boolean);
  if (parts.length === 0) return false;
  return BLOCKED_HOME_NAMES.has(parts[0].toLowerCase())
    || parts.some(part => EXCLUDED_DIRECTORIES.has(part.toLowerCase()));
}

// Valida una carpeta antes de agregarla como área de trabajo. Devuelve su ruta real.
export async function validateWorkspaceArea(input) {
  if (typeof input !== 'string' || !isAbsolute(input.trim())) throw new Error('La carpeta debe tener una ruta absoluta');
  const given = input.trim();
  let stats;
  try {
    stats = await lstat(given);
  } catch (error) {
    if (error.code === 'ENOENT') throw new Error('La carpeta no existe');
    throw error;
  }
  if (stats.isSymbolicLink()) throw new Error('No se permiten enlaces simbólicos como área de trabajo');
  if (!stats.isDirectory()) throw new Error('El área de trabajo debe ser una carpeta');
  const real = await realpath(given);
  if (real === '/') throw new Error('La raíz del equipo no puede ser área de trabajo');
  if (SYSTEM_PATH_PREFIXES.some(prefix => isInsideDir(prefix, real))) {
    throw new Error('Esa ruta es del sistema y no puede ser área de trabajo');
  }
  const home = await realpath(homedir());
  if (isInsideDir(home, real) && real !== home && isBlockedHomePath(relative(home, real))) {
    throw new Error('Esa carpeta está protegida y no puede ser área de trabajo');
  }
  return real;
}

// Áreas válidas actuales (rutas reales). Un área que ya no es válida se ignora.
async function currentWorkspaceAreas() {
  const configured = await workspaceAreasProvider();
  const areas = [];
  for (const area of configured ?? []) {
    try {
      areas.push(await validateWorkspaceArea(area));
    } catch {
      // área inválida o eliminada: no se usa
    }
  }
  return areas;
}

async function resolveAreaProject(projectPath) {
  const real = await realpath(projectPath).catch(error => {
    if (error.code === 'ENOENT') throw new Error(`Proyecto no existe: ${projectPath}`);
    throw error;
  });
  const areas = await currentWorkspaceAreas();
  const area = areas.find(a => isInsideDir(a, real));
  if (!area) throw new Error('La carpeta no está dentro de un área de trabajo permitida');
  if (!(await lstat(real)).isDirectory()) throw new Error('El proyecto debe ser una carpeta');
  await rejectIncludedSymlinks(real);
  return { root: area, sourceDir: real, projectPath: real };
}

// Lista las carpetas dentro de un área de trabajo. Sin ruta: lista las áreas.
export async function listWorkspaceFolders({ path: target = '' } = {}) {
  const areas = await currentWorkspaceAreas();
  if (!target) {
    const folders = [];
    for (const area of areas) {
      folders.push({ name: basename(area), projectPath: area, hasPackageJson: await hasPackageJson(area) });
    }
    return { path: '', parent: null, folders };
  }
  if (!isAbsolute(target)) throw new Error('La ruta debe ser absoluta');
  const real = await realpath(target).catch(error => {
    if (error.code === 'ENOENT') throw new Error('La carpeta no existe');
    throw error;
  });
  const area = areas.find(a => isInsideDir(a, real));
  if (!area) throw new Error('La carpeta no está dentro de un área de trabajo permitida');
  if (!(await lstat(real)).isDirectory()) throw new Error('La ruta no es una carpeta');
  const folders = [];
  for (const entry of await readdir(real, { withFileTypes: true })) {
    if (entry.name.startsWith('.') || !entry.isDirectory()) continue;
    const childPath = join(real, entry.name);
    if (isExcludedProjectPath(entry.name)) continue;
    folders.push({ name: entry.name, projectPath: childPath, hasPackageJson: await hasPackageJson(childPath) });
  }
  folders.sort((a, b) => a.name.localeCompare(b.name, 'es'));
  return { path: real, parent: real === area ? null : dirname(real), folders };
}

async function hasPackageJson(dir) {
  try {
    return (await lstat(join(dir, 'package.json'))).isFile();
  } catch {
    return false;
  }
}

async function resolveProject(projectsRoot, projectPath) {
  if (typeof projectPath === 'string' && isAbsolute(projectPath.trim())) {
    return resolveAreaProject(projectPath.trim());
  }
  const root = await resolveProjectsRoot(projectsRoot);
  const normalizedPath = normalizeProjectPath(projectPath);
  const candidate = resolve(root, normalizedPath);
  if (isOutside(root, candidate)) throw new Error('projectPath fuera de PROJECTS_ROOT');
  try {
    let current = root;
    for (const part of normalizedPath.split(/[\\/]+/)) {
      current = join(current, part);
      if ((await lstat(current)).isSymbolicLink()) throw new Error('Symlink no permitido en projectPath');
    }
    const stats = await lstat(candidate);
    if (!stats.isDirectory()) throw new Error('El proyecto debe ser una carpeta');
  } catch (error) {
    if (error.code === 'ENOENT') throw new Error(`Proyecto no existe: ${normalizedPath}`);
    throw error;
  }
  const sourceDir = await realpath(candidate);
  if (isOutside(root, sourceDir)) throw new Error('projectPath fuera de PROJECTS_ROOT');
  await rejectIncludedSymlinks(sourceDir);
  return { root, sourceDir, projectPath: relative(root, sourceDir) };
}

async function readPackage(sourceDir) {
  let raw;
  try {
    raw = await readFile(join(sourceDir, 'package.json'), 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') throw new Error('El proyecto no contiene package.json');
    throw error;
  }
  let packageJson;
  try {
    packageJson = JSON.parse(raw);
  } catch {
    throw new Error('package.json contiene JSON inválido');
  }
  const scripts = packageJson?.scripts && typeof packageJson.scripts === 'object' && !Array.isArray(packageJson.scripts)
    ? Object.fromEntries(Object.entries(packageJson.scripts).filter(([, value]) => typeof value === 'string'))
    : {};
  return {
    name: typeof packageJson?.name === 'string' && packageJson.name.trim()
      ? packageJson.name.trim()
      : basename(sourceDir),
    scripts,
  };
}

async function hasGitMetadata(sourceDir) {
  try {
    const stats = await lstat(join(sourceDir, '.git'));
    if (stats.isSymbolicLink()) throw new Error('Symlink no permitido en .git');
    return stats.isDirectory() || stats.isFile();
  } catch (error) {
    if (error.code === 'ENOENT') return false;
    throw error;
  }
}

// Lista las carpetas de primer nivel que tienen package.json, sin ocultas ni symlinks.
export async function listLocalProjects({ projectsRoot } = {}) {
  const root = await resolveProjectsRoot(projectsRoot);
  const entries = await readdir(root, { withFileTypes: true });
  const projects = [];
  for (const entry of entries) {
    if (entry.name.startsWith('.') || isExcludedProjectPath(entry.name)) continue;
    if (!entry.isDirectory()) continue;
    const dir = join(root, entry.name);
    try {
      const stats = await lstat(join(dir, 'package.json'));
      if (!stats.isFile()) continue;
    } catch {
      continue;
    }
    projects.push({ projectPath: entry.name, name: entry.name });
  }
  return projects.sort((a, b) => a.name.localeCompare(b.name, 'es'));
}

const SAFE_NEW_PROJECT_NAME_RE = /^[a-z0-9][a-z0-9._-]{0,62}$/i;

// Crea una carpeta nueva dentro de PROJECTS_ROOT con un package.json y un README mínimos.
// El script "build" solo comprueba que exista README.md; el usuario puede cambiarlo.
export async function createLocalProject({ projectsRoot, name, parentPath = '' }) {
  const projectName = typeof name === 'string' ? name.trim() : '';
  if (!SAFE_NEW_PROJECT_NAME_RE.test(projectName) || projectName.endsWith('.')) {
    throw new Error('Nombre de proyecto inválido: usa letras, números, punto, guion o guion bajo (máximo 63).');
  }
  let dir;
  let projectRef;
  if (parentPath) {
    const parent = await listWorkspaceFolders({ path: parentPath });
    if (!parent.path) throw new Error('Elige una carpeta dentro de un área de trabajo');
    dir = join(parent.path, projectName);
    projectRef = dir;
  } else {
    const root = await resolveProjectsRoot(projectsRoot);
    dir = join(root, projectName);
    projectRef = projectName;
  }
  try {
    await mkdir(dir);
  } catch (error) {
    if (error.code === 'EEXIST') throw new Error(`Ya existe un proyecto llamado ${projectName}`);
    throw error;
  }
  const packageJson = {
    name: projectName,
    private: true,
    version: '0.1.0',
    scripts: {
      build: "node -e \"require('fs').accessSync('README.md')\"",
    },
  };
  await writeFile(join(dir, 'package.json'), `${JSON.stringify(packageJson, null, 2)}\n`, 'utf8');
  await writeFile(join(dir, 'README.md'), `# ${projectName}\n\nProyecto creado desde OmniPilot Lite.\n`, 'utf8');
  return inspectLocalProject({ projectsRoot, projectPath: projectRef });
}

// Carpeta sin package.json: se puede trabajar en ella, pero sus ejecuciones no tienen prueba de aceptación.
export const NO_ACCEPTANCE = 'sin-prueba-de-aceptacion';

export async function inspectLocalProject({ projectsRoot, projectPath }) {
  const project = await resolveProject(projectsRoot, projectPath);
  const hasPackage = await hasPackageJson(project.sourceDir);
  const packageInfo = hasPackage
    ? await readPackage(project.sourceDir)
    : { name: basename(project.sourceDir), scripts: {} };
  return {
    name: packageInfo.name,
    projectPath: project.projectPath,
    scripts: Object.keys(packageInfo.scripts).filter(isAllowedAcceptanceScript).sort(),
    isGitRepository: await hasGitMetadata(project.sourceDir),
    noPackage: !hasPackage,
  };
}

export async function validateLocalProjectSource({ projectsRoot, projectPath, acceptanceScript }) {
  if (typeof acceptanceScript !== 'string' || !acceptanceScript.trim()) {
    throw new Error('acceptanceScript requerido');
  }
  const script = acceptanceScript.trim();
  if (script === NO_ACCEPTANCE) {
    const project = await resolveProject(projectsRoot, projectPath);
    if (await hasPackageJson(project.sourceDir)) {
      throw new Error('Esta carpeta tiene package.json: elige un script de aceptación');
    }
    return { type: 'local-project', projectPath: project.projectPath, acceptanceScript: NO_ACCEPTANCE };
  }
  if (!isAllowedAcceptanceScript(script)) {
    throw new Error(`Script de aceptación inexistente o no permitido por la allowlist segura: ${script}`);
  }
  const project = await resolveProject(projectsRoot, projectPath);
  const packageInfo = await readPackage(project.sourceDir);
  if (!Object.hasOwn(packageInfo.scripts, script)) {
    throw new Error(`Script de aceptación inexistente: ${script}`);
  }
  return { type: 'local-project', projectPath: project.projectPath, acceptanceScript: script };
}

export async function captureAcceptanceManifest(workspaceDir, scriptName) {
  if (!isAllowedAcceptanceScript(scriptName)) {
    throw new Error(`Script de aceptación no permitido por la allowlist segura: ${scriptName}`);
  }
  const rawPkg = await readFile(join(workspaceDir, 'package.json'), 'utf8');
  const pkg = JSON.parse(rawPkg);
  const scriptDefinition = pkg?.scripts?.[scriptName];
  if (typeof scriptDefinition !== 'string' || !scriptDefinition.trim()) {
    throw new Error(`Script de aceptación inexistente: ${scriptName}`);
  }
  let lockfileHash = null;
  try {
    const rawLock = await readFile(join(workspaceDir, 'package-lock.json'), 'utf8');
    lockfileHash = sha256(rawLock);
  } catch (e) {
    if (e.code !== 'ENOENT') throw e;
  }
  return Object.freeze({
    scriptName,
    scriptDefinition,
    packageJsonHash: sha256(rawPkg),
    lockfileHash,
  });
}

export async function verifyAcceptanceManifest(workspaceDir, manifest) {
  if (!manifest || !isAllowedAcceptanceScript(manifest.scriptName)) {
    const err = new Error('La definición de la prueba de aceptación cambió durante la ejecución.');
    err.runStatus = 'acceptance_manifest_changed';
    throw err;
  }
  let rawPkg;
  try {
    rawPkg = await readFile(join(workspaceDir, 'package.json'), 'utf8');
  } catch {
    const err = new Error('La definición de la prueba de aceptación cambió durante la ejecución.');
    err.runStatus = 'acceptance_manifest_changed';
    throw err;
  }
  let pkg;
  try {
    pkg = JSON.parse(rawPkg);
  } catch {
    const err = new Error('La definición de la prueba de aceptación cambió durante la ejecución.');
    err.runStatus = 'acceptance_manifest_changed';
    throw err;
  }
  const currentDef = pkg?.scripts?.[manifest.scriptName];
  if (currentDef !== manifest.scriptDefinition || sha256(rawPkg) !== manifest.packageJsonHash) {
    const err = new Error('La definición de la prueba de aceptación cambió durante la ejecución.');
    err.runStatus = 'acceptance_manifest_changed';
    throw err;
  }
  if (manifest.lockfileHash) {
    let rawLock;
    try {
      rawLock = await readFile(join(workspaceDir, 'package-lock.json'), 'utf8');
    } catch {
      const err = new Error('La definición de la prueba de aceptación cambió durante la ejecución.');
      err.runStatus = 'acceptance_manifest_changed';
      throw err;
    }
    if (sha256(rawLock) !== manifest.lockfileHash) {
      const err = new Error('La definición de la prueba de aceptación cambió durante la ejecución.');
      err.runStatus = 'acceptance_manifest_changed';
      throw err;
    }
  }
  return true;
}

export async function copyLocalProject({ projectsRoot, projectPath, acceptanceScript, destination }) {
  const source = await validateLocalProjectSource({ projectsRoot, projectPath, acceptanceScript });
  const { sourceDir } = await resolveProject(projectsRoot, source.projectPath);
  await cp(sourceDir, destination, {
    recursive: true,
    errorOnExist: true,
    force: false,
    filter: path => !isExcludedProjectPath(relative(sourceDir, path)),
  });
  return source;
}
