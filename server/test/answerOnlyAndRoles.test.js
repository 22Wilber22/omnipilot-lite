import { describe, it, expect } from 'vitest';
import { parseStructuredOrchestratorReply } from '../src/orchestrator/chatOrchestrator.js';
import { isInformationQuestion } from '../src/orchestrator/messageClassifier.js';
import { canAgentRun } from '../src/orchestrator/router.js';

const planReply = JSON.stringify({
  reply: 'Un plan de implementación es la lista de pasos antes de cambiar código.',
  intent: 'conceptual-plan',
  actions: ['convert-to-task'],
  plan: null,
});

describe('preguntas sin plan', () => {
  it('con answerOnly el tipo, las acciones y el plan se anulan aunque el modelo los devuelva', () => {
    const out = parseStructuredOrchestratorReply(planReply, 'plan-conceptual', { answerOnly: true });
    expect(out.type).toBe('chat');
    expect(out.actions).toEqual([]);
    expect(out.plan).toBeNull();
  });

  it('sin answerOnly se conserva el comportamiento de plan conceptual', () => {
    const out = parseStructuredOrchestratorReply(planReply, 'plan-conceptual', {});
    expect(out.type).toBe('plan-conceptual');
  });

  it('detecta preguntas de información con inicio interrogativo', () => {
    expect(isInformationQuestion('¿Qué archivo tiene las pruebas?')).toBe(true);
    expect(isInformationQuestion('¿Cómo funciona la compuerta?')).toBe(true);
    expect(isInformationQuestion('Implementa la validación de contraseña.')).toBe(false);
    expect(isInformationQuestion('¿Puedes corregir el build?')).toBe(false);
  });
});

describe('roles de agentes', () => {
  it('Codex puede revisar en solo lectura', () => {
    expect(canAgentRun('codex', 'review', 'read-only')).toBe(true);
  });

  it('Antigravity no puede escribir con workspace-write, pero sí con accept-edits', () => {
    expect(canAgentRun('antigravity', 'code-write', 'workspace-write')).toBe(false);
    expect(canAgentRun('antigravity', 'code-write', 'accept-edits')).toBe(true);
  });
});
