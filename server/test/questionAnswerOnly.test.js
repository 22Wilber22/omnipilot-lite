import { describe, it, expect } from 'vitest';
import { classifyMessage } from '../src/orchestrator/messageClassifier.js';

describe('preguntas se responden sin plan', () => {
  it('una pregunta se clasifica como question y no como task', () => {
    expect(classifyMessage('¿Cómo funciona la compuerta de auto-mejora?')).toBe('question');
    expect(classifyMessage('¿Qué es Claude?')).toBe('question');
  });

  it('una tarea de código sigue siendo task', () => {
    expect(classifyMessage('Implementa la validación de contraseña.')).toBe('task');
  });
});
