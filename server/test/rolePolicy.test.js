import { describe, it, expect } from 'vitest';
import { applyFixedRoles, DEFAULT_ROLES } from '../src/orchestrator/rolePolicy.js';

const plan = {
  goal: 'g', acceptance: 'build', risks: [],
  steps: [
    { id: 's1', agent: 'claude', role: 'review', task: 'revisar', depends_on: [], inputs: [], expected_output: 'x' },
    { id: 's2', agent: 'claude', role: 'implement', task: 'cambiar', depends_on: ['s1'], inputs: [], expected_output: 'x' },
    { id: 's3', agent: 'local-verifier', role: 'verify', task: 'probar', depends_on: ['s2'], inputs: [], expected_output: 'x' },
  ],
};

describe('applyFixedRoles', () => {
  it('automático usa el agente por defecto del rol (Antigravity)', () => {
    const out = applyFixedRoles(plan, DEFAULT_ROLES);
    expect(out.steps[0].agent).toBe('antigravity');
    expect(out.steps[1].agent).toBe('antigravity');
    expect(out.steps[2].agent).toBe('local-verifier');
  });

  it('un rol fijo reasigna sus pasos y deja los demás', () => {
    const out = applyFixedRoles(plan, { ...DEFAULT_ROLES, implement: 'antigravity' });
    expect(out.steps[1].agent).toBe('antigravity');
    expect(out.steps[0].agent).toBe('antigravity');
    expect(out.steps[2].agent).toBe('local-verifier');
  });

  it('no cambia el verificador aunque se pase un rol inválido', () => {
    const out = applyFixedRoles(plan, { verify: 'codex' });
    expect(out.steps[2].agent).toBe('local-verifier');
  });

  it('tolera plan nulo', () => {
    expect(applyFixedRoles(null, DEFAULT_ROLES)).toBeNull();
  });
});
