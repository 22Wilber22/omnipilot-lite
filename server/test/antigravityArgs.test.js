import { describe, it, expect } from 'vitest';
import { buildAntigravityArgs } from '../src/connectors/antigravityConnector.js';

describe('buildAntigravityArgs', () => {
  it('no envía --effort cuando el modelo ya trae el nivel en su nombre', () => {
    const args = buildAntigravityArgs({ prompt: 'x', effort: 'low', model: 'gemini-4-neon-medium', mode: 'accept-edits' });
    expect(args).toContain('--model');
    expect(args).not.toContain('--effort');
  });

  it('envía --effort cuando el modelo no trae nivel', () => {
    const args = buildAntigravityArgs({ prompt: 'x', effort: 'high', model: 'gemini-4-neon', mode: 'plan' });
    expect(args).toContain('--effort');
    expect(args[args.indexOf('--effort') + 1]).toBe('high');
  });
});
