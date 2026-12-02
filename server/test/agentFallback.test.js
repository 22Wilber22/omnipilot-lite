import { describe, it, expect } from 'vitest';
import { fallbackCandidates, pickReviewer } from '../src/orchestrator/agentFallback.js';

describe('fallbackCandidates', () => {
  it('pone el preferido primero y luego los habilitados', () => {
    expect(fallbackCandidates('claude', {})).toEqual(['claude', 'antigravity', 'codex']);
  });

  it('omite agentes deshabilitados en configuración', () => {
    expect(fallbackCandidates('antigravity', { codex: { enabled: false } })).toEqual(['antigravity', 'claude']);
  });
});

describe('pickReviewer', () => {
  it('no deja que el escritor se revise a sí mismo', () => {
    expect(pickReviewer('review', 'antigravity', 'antigravity')).toBe('codex');
  });

  it('si los otros revisores están desactivados, el escritor revisa (Codex)', () => {
    expect(pickReviewer('review', 'codex', 'codex')).toBe('codex');
  });

  it('mantiene el preferido si es otro agente', () => {
    expect(pickReviewer('review', 'claude', 'antigravity')).toBe('claude');
  });

  it('no cambia pasos que no son de revisión', () => {
    expect(pickReviewer('plan', 'antigravity', 'antigravity')).toBe('antigravity');
  });
});
