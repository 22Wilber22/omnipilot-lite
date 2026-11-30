// Niveles de uso por IA (panel "E. Uso de IA"). Se traducen a esfuerzo del CLI cuando la IA lo soporta.
export const USAGE_LEVELS = Object.freeze(['minimo', 'bajo', 'medio', 'alto', 'maximo']);
export const USAGE_PROVIDERS = Object.freeze(['codex', 'antigravity', 'claude']);
export const DEFAULT_USAGE_LEVELS = Object.freeze({ codex: 'medio', antigravity: 'bajo', claude: 'bajo' });

const EFFORT_BY_LEVEL = Object.freeze({ minimo: 'low', bajo: 'low', medio: 'medium', alto: 'high', maximo: 'max' });

// Devuelve el esfuerzo del CLI para un nivel, o null si el nivel no es válido.
export function usageLevelToEffort(level) {
  return Object.hasOwn(EFFORT_BY_LEVEL, level) ? EFFORT_BY_LEVEL[level] : null;
}

// Máximo necesita más tiempo por paso; los demás niveles usan el timeout base.
export const MAXIMO_STEP_TIMEOUT_MS = 5 * 60 * 1000;

export function stepTimeoutForLevel(level, baseMs) {
  return level === 'maximo' ? Math.max(baseMs, MAXIMO_STEP_TIMEOUT_MS) : baseMs;
}
