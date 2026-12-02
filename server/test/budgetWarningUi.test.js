import { describe, it, expect } from 'vitest';
import { buildActivityMessages } from '../../web/src/utils/runStatus.js';

describe('feed de actividad: aviso de presupuesto USD', () => {
  it('muestra budget.warning como advertencia de OmniPilot', () => {
    const events = [
      { seq: 7, type: 'budget.warning', at: '2026-12-01T21:00:05.000Z', message: 'Presupuesto USD superado ($0.1000 / $0.0500); el paso continúa' },
    ];
    const list = buildActivityMessages(events);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ actor: 'OmniPilot', kind: 'warn', text: expect.stringMatching(/Presupuesto USD superado/) });
  });
});
