// Roles del orquestador configurables en Ajustes. 'auto' deja que el orquestador elija el agente.
export const ORCHESTRATOR_ROLES = Object.freeze(['plan', 'review', 'implement', 'fix']);
export const ROLE_AGENT_CHOICES = Object.freeze(['auto', 'antigravity', 'codex', 'claude']);
export const DEFAULT_ROLES = Object.freeze({ plan: 'auto', review: 'auto', implement: 'auto', fix: 'auto' });

// Si el usuario fijó un agente para un rol, cada paso de ese rol usa ese agente.
export function applyFixedRoles(plan, roles = {}) {
  if (!plan || !Array.isArray(plan.steps)) return plan;
  const steps = plan.steps.map(step => {
    const fixed = roles?.[step.role];
    if (!ORCHESTRATOR_ROLES.includes(step.role) || !fixed || fixed === 'auto') return step;
    return { ...step, agent: fixed };
  });
  return { ...plan, steps };
}
