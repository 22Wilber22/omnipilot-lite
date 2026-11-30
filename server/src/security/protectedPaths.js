// Zonas protegidas (ver AGENTS.md). Un paso de escritura que las toque falla con zona_protegida.
const PROTECTED_EXACT = new Set([
  'server/src/index.js',                       // generación y manejo del token local
  'server/src/orchestrator/planExecutor.js',   // ejecutor y lista de scripts permitidos
  'server/src/projects/localProjects.js',      // allowlist de scripts de aceptación
  'server/src/memory/settingsStore.js',        // configuración de presupuesto y proveedores
  'server/src/metrics/usageTracker.js',        // presupuestos y tarifas
  'server/src/orchestrator/usageLevels.js',    // niveles de uso y timeouts
  'AGENTS.md',
  'CLAUDE.md',
]);
const PROTECTED_PREFIXES = ['server/src/security/'];

export function isProtectedPath(path) {
  const normalized = String(path || '').replace(/\\/g, '/').replace(/^\.\//, '');
  if (PROTECTED_EXACT.has(normalized)) return true;
  return PROTECTED_PREFIXES.some(prefix => normalized.startsWith(prefix));
}
