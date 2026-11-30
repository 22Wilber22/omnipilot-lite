// Cadena de respaldo por rol (estilo LiteLLM) y separación revisor/escritor (AutoDev).
const CHAIN = Object.freeze(['antigravity', 'codex', 'claude']);

// El agente preferido primero y luego los demás habilitados.
export function fallbackCandidates(preferred, providers = {}) {
  const enabled = agent => providers?.[agent]?.enabled !== false;
  const rest = CHAIN.filter(agent => agent !== preferred && enabled(agent));
  return [preferred, ...rest];
}

// Si la revisión la haría el mismo agente que escribió el código, usa otro agente.
export function pickReviewer(role, preferred, writer) {
  if (role !== 'review' || !writer || preferred !== writer) return preferred;
  return CHAIN.find(agent => agent !== writer) ?? preferred;
}
