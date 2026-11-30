import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Raíz del repo: server/src/orchestrator → ../../..
const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
let cache = null;

// Lee AGENTS.md una vez. Si no existe, el prompt sigue funcionando sin bloque compartido.
export function loadSharedInstructions() {
  if (cache !== null) return cache;
  try {
    cache = readFileSync(join(REPO_ROOT, 'AGENTS.md'), 'utf8').trim();
  } catch {
    cache = '';
  }
  return cache;
}

export function sharedInstructionsBlock() {
  const text = loadSharedInstructions();
  return text ? `<instrucciones_compartidas>\n${text}\n</instrucciones_compartidas>` : '';
}
