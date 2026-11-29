import { describe, it, expect } from 'vitest';
import {
  buildActivityMessages,
  formatProviderTokens,
  formatTokenLevel,
  getAcceptanceLabel,
  getRunStatusLabel,
  getStepDisplayStatus,
} from '../../web/src/utils/runStatus.js';

describe('runStatus UI helpers', () => {
  it('mapea run.status a etiquetas exactas sin "Pruebas fallidas" por defecto', () => {
    expect(getRunStatusLabel({ status: 'pending' })).toBe('Pendiente de aprobación');
    expect(getRunStatusLabel({ status: 'running' })).toBe('En ejecución');
    expect(getRunStatusLabel({ status: 'completed' })).toBe('Pruebas aprobadas');
    expect(getRunStatusLabel({ status: 'cancelled' })).toBe('Ejecución cancelada');
    expect(getRunStatusLabel({ status: 'failed' }, [])).toBe('Fallido');
    expect(getRunStatusLabel(
      { status: 'failed' },
      [{ type: 'step.failed', step: 's2', role: 'implement', agent: 'codex', reason: 'sin_cambios' }],
    )).toBe('Fallido (sin_cambios)');
    expect(getRunStatusLabel(
      { status: 'failed' },
      [{ type: 'step.failed', step: 's3', role: 'verify', agent: 'local-verifier', message: 'Prueba fallida (exit 1)' }],
    )).toBe('Prueba fallida (exit 1)');
  });

  it('mapea estados de paso incluyendo Sin cambios y En curso', () => {
    expect(getStepDisplayStatus(null).label).toBe('Pendiente');
    expect(getStepDisplayStatus({ status: 'running' }).label).toBe('En curso');
    expect(getStepDisplayStatus({ status: 'completed' }).label).toBe('Completado');
    expect(getStepDisplayStatus({ status: 'failed', reason: 'sin_cambios' }).label).toBe('Sin cambios');
    expect(getStepDisplayStatus({ status: 'failed', reason: 'timeout' }).label).toBe('Fallido');
  });

  it('usa plan.acceptance como comando de aceptación en lugar del comando fijo', () => {
    expect(getAcceptanceLabel({ executionPlan: { acceptance: 'test' }, source: { type: 'template' } })).toBe('npm run test');
    expect(getAcceptanceLabel({ source: { type: 'local-project', acceptanceScript: 'lint' } })).toBe('npm run lint');
  });

  it('muestra tokens reales sin inventar cero y "Midiendo…" mientras corre', () => {
    expect(formatProviderTokens({ tokens: 0, reported: false, level: 'idle' }, { isRunning: false })).toBe('—');
    expect(formatProviderTokens({ tokens: 0, reported: false, level: 'idle' }, { isRunning: true })).toBe('Midiendo…');
    expect(formatProviderTokens({ tokens: null, reported: false, level: 'unavailable' }, { isRunning: false })).toBe('—');
    expect(formatProviderTokens({ tokens: 54609, budget: 40000, reported: true, level: 'limit' })).toBe((54609).toLocaleString());
    expect(formatTokenLevel('low')).toBe('Bajo');
    expect(formatTokenLevel('medium')).toBe('Medio');
    expect(formatTokenLevel('high')).toBe('Alto');
  });

  it('atribuye cada paso y files.changed a su actor real (Claude, Codex, Antigravity, Verificador local)', () => {
    const events = [
      { seq: 1, at: '2026-11-28T15:11:38.000Z', type: 'step.started', step: 's1', role: 'plan', agent: 'antigravity', message: 'Iniciando s1' },
      { seq: 2, at: '2026-11-28T15:12:19.000Z', type: 'step.started', step: 's2', role: 'implement', agent: 'claude', message: 'Iniciando s2' },
      { seq: 3, at: '2026-11-28T15:12:34.000Z', type: 'files.changed', step: 's2', files: ['README.md'] },
      { seq: 4, at: '2026-11-28T15:12:34.100Z', type: 'step.completed', step: 's2', role: 'implement', agent: 'claude', message: 'Paso s2 completado' },
      { seq: 5, at: '2026-11-28T15:12:35.000Z', type: 'step.started', step: 's3', role: 'verify', agent: 'local-verifier', message: 'Iniciando s3' },
    ];
    const items = buildActivityMessages(events);
    expect(items.map(i => `${i.actor}:${i.text}`)).toEqual([
      'Antigravity:Iniciando s1',
      'Claude:Iniciando s2',
      'Claude:Archivos actualizados: README.md',
      'Claude:Paso s2 completado',
      'Verificador local:Iniciando s3',
    ]);
  });
});
