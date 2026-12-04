import { describe, it, expect } from 'vitest';
import { detectRequestedProvider } from '../src/orchestrator/chatOrchestrator.js';

describe('IA nombrada en el chat', () => {
  it('detecta la IA que el usuario nombra', () => {
    expect(detectRequestedProvider('pregúntale a Claude cómo va el plan')).toBe('claude');
    expect(detectRequestedProvider('con gemini, revisa esto')).toBe('antigravity');
    expect(detectRequestedProvider('Codex, corrige el login')).toBe('codex');
  });

  it('sin nombre de IA no cambia el orquestador configurado', () => {
    expect(detectRequestedProvider('revisa el login del proyecto')).toBeNull();
    expect(detectRequestedProvider('')).toBeNull();
    expect(detectRequestedProvider(null)).toBeNull();
  });

  it('si nombra varias IA, no decide por ninguna', () => {
    expect(detectRequestedProvider('compara claude y codex')).toBeNull();
  });
});

import { runOrchestratorChat } from '../src/orchestrator/chatOrchestrator.js';
describe('modelo al cambiar de IA por mención', () => {
  it('un modelo de Antigravity no se envía al CLI de Claude', async () => {
    const seen = [];
    const claude = {
      async isAvailable() { return { available: true }; },
      async run(_p, opts) { seen.push(opts.model); return { ok: true, untrustedResponse: JSON.stringify({ reply: 'ok', intent: 'chat', actions: [] }) }; },
    };
    await runOrchestratorChat({ text: 'Hola', provider: 'claude', model: 'gemini-4-neon-low', claude });
    expect(seen).toEqual([null]);
  });

  it('un modelo de Claude sí se envía', async () => {
    const seen = [];
    const claude = {
      async isAvailable() { return { available: true }; },
      async run(_p, opts) { seen.push(opts.model); return { ok: true, untrustedResponse: JSON.stringify({ reply: 'ok', intent: 'chat', actions: [] }) }; },
    };
    await runOrchestratorChat({ text: 'Hola', provider: 'claude', model: 'claude-sonnet-5-5', claude });
    expect(seen).toEqual(['claude-sonnet-5-5']);
  });
});

describe('preguntas dirigidas a una IA', () => {
  it('el prompt pide responder la pregunta, no describir el enrutamiento', async () => {
    const prompts = [];
    const claude = {
      async isAvailable() { return { available: true }; },
      async run(p) { prompts.push(p); return { ok: true, untrustedResponse: JSON.stringify({ reply: 'ok', intent: 'chat', actions: [] }) }; },
    };
    await runOrchestratorChat({ text: 'qué es un plan', provider: 'claude', claude });
    expect(prompts[0]).toContain('No describas el enrutamiento');
  });
});

import { mkdtemp, mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chatProjectFolder } from '../src/api/app.js';
describe('carpeta del proyecto para el chat', () => {
  it('resuelve el nombre guardado dentro de la carpeta de proyectos y descarta rutas inexistentes', async () => {
    const root = await mkdtemp(join(tmpdir(), 'omni-projects-'));
    try {
      await mkdir(join(root, 'prueba-omnipilot'));
      expect(chatProjectFolder({ projectConfig: { projectPath: 'prueba-omnipilot' } }, root)).toBe(join(root, 'prueba-omnipilot'));
      expect(chatProjectFolder({ projectConfig: { projectPath: 'no-existe' } }, root)).toBeNull();
      expect(chatProjectFolder({ projectConfig: null }, root)).toBeNull();
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});

describe('carpeta del proyecto sin PROJECTS_ROOT', () => {
  it('usa ~/OmniPilotProjects por defecto sin lanzar error', () => {
    expect(() => chatProjectFolder({ projectConfig: { projectPath: 'no-existe-zz' } }, undefined)).not.toThrow();
    expect(chatProjectFolder({ projectConfig: { projectPath: 'no-existe-zz' } }, undefined)).toBeNull();
  });
});

import { createConversationStore } from '../src/memory/conversationStore.js';
describe('IA que respondió cada mensaje', () => {
  it('guarda el proveedor en el mensaje del asistente', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'omni-prov-'));
    try {
      const store = createConversationStore(dir);
      const conv = await store.create();
      const { message } = await store.appendMessage(conv.id, { role: 'orchestrator', type: 'chat', text: 'hola', provider: 'claude' });
      expect(message.provider).toBe('claude');
      const loaded = await store.get(conv.id);
      expect(loaded.messages[0].provider).toBe('claude');
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

import { loadSharedInstructions } from '../src/orchestrator/sharedInstructions.js';
describe('instrucciones compartidas para los agentes', () => {
  it('AGENTS.md existe y entra al prompt del orquestador', async () => {
    expect(loadSharedInstructions()).toContain('Instrucciones compartidas');
    const prompts = [];
    const claude = {
      async isAvailable() { return { available: true }; },
      async run(p) { prompts.push(p); return { ok: true, untrustedResponse: JSON.stringify({ reply: 'ok', intent: 'chat', actions: [] }) }; },
    };
    await runOrchestratorChat({ text: 'hola', provider: 'claude', claude });
    expect(prompts[0]).toContain('<instrucciones_compartidas>');
  });
});

import { buildStepPrompt } from '../src/orchestrator/planExecutor.js';
import { buildSkillRulesForRole } from '../src/orchestrator/oddSkills.js';
describe('skills activas llegan al prompt del paso', () => {
  const step = { id: 's2', role: 'implement', agent: 'codex', task: 'Corregir', depends_on: [] };
  it('una skill activa añade su regla al prompt del paso', () => {
    const rules = buildSkillRulesForRole(['focused-changes'], 'implement', { goal: 'x' });
    const prompt = buildStepPrompt(step, {}, { skillRules: rules });
    expect(prompt).toContain('Reglas de skills activas');
    expect(prompt).toContain(rules[0]);
  });
  it('sin skills activas no añade el bloque', () => {
    const prompt = buildStepPrompt(step, {}, { skillRules: [] });
    expect(prompt).not.toContain('Reglas de skills activas');
  });
});
