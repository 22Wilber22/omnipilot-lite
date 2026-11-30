import { describe, it, expect } from 'vitest';
import { buildStepPrompt } from '../src/orchestrator/planExecutor.js';

describe('buildStepPrompt', () => {
  it('indica editar en el directorio de trabajo en pasos de escritura', () => {
    const prompt = buildStepPrompt({ id: 's1', role: 'implement', agent: 'claude', task: 'x', depends_on: [] });
    expect(prompt).toContain('Edita los archivos dentro de ese directorio');
    expect(prompt).toContain('No crees copias ni escribas en otras rutas');
  });

  it('no añade esa instrucción en pasos de solo lectura', () => {
    const prompt = buildStepPrompt({ id: 's1', role: 'plan', agent: 'claude', task: 'x', depends_on: [] });
    expect(prompt).not.toContain('No crees copias');
  });
});

describe('buildStepPrompt meta del run', () => {
  it('incluye la meta del run para que la revisión la conozca', () => {
    const prompt = buildStepPrompt({ id: 's2', role: 'review', agent: 'codex', task: 'revisar', depends_on: [] }, {}, { goal: 'Cambiar el placeholder' });
    expect(prompt).toContain('Meta del run: Cambiar el placeholder');
  });
});
