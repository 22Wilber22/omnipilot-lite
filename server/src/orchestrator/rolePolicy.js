// Roles del orquestador configurables en Ajustes.
// 'auto' usa el agente por defecto de ese rol. Un agente fijo por el usuario siempre gana.
export const ORCHESTRATOR_ROLES = Object.freeze(['plan', 'review', 'implement', 'fix']);
export const ROLE_AGENT_CHOICES = Object.freeze(['auto', 'antigravity', 'codex', 'claude']);
export const DEFAULT_ROLES = Object.freeze({ plan: 'auto', review: 'auto', implement: 'auto', fix: 'auto' });
export const ROLE_DEFAULT_AGENT = Object.freeze({ plan: 'antigravity', review: 'antigravity', implement: 'antigravity', fix: 'antigravity' });

// Reasigna cada paso de un rol con agente fijo o automático. El verificador no cambia.
export function applyFixedRoles(plan, roles = {}) {
  if (!plan || !Array.isArray(plan.steps)) return plan;
  const steps = plan.steps.map(step => {
    if (!ORCHESTRATOR_ROLES.includes(step.role)) return step;
    const chosen = roles?.[step.role];
    const agent = chosen && chosen !== 'auto' ? chosen : ROLE_DEFAULT_AGENT[step.role];
    return { ...step, agent };
  });
  return { ...plan, steps };
}
