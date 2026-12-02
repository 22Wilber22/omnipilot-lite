// Cadena de respaldo por rol (estilo LiteLLM) y separación revisor/escritor (AutoDev).
const CHAIN = Object.freeze(['antigravity', 'codex', 'claude']);

// El agente preferido primero y luego los demás habilitados.
export function fallbackCandidates(preferred, providers = {}) {
  const enabled = agent => providers?.[agent]?.enabled !== false;
  const rest = CHAIN.filter(agent => agent !== preferred && enabled(agent));
  return [preferred, ...rest];
}

// Revisores desactivados: Antigravity no puede revisar en modo headless (falta permiso de comandos)
// y Claude no tiene conexión. Mientras estén aquí, la revisión la hace el escritor (Codex).
export const REVIEWERS_OFF = Object.freeze(new Set(['antigravity', 'claude']));

// Si la revisión la haría el mismo agente que escribió el código, usa otro agente disponible.
export function pickReviewer(role, preferred, writer) {
  if (role !== 'review' || !writer || preferred !== writer) return preferred;
  return CHAIN.find(agent => agent !== writer && !REVIEWERS_OFF.has(agent)) ?? preferred;
}
