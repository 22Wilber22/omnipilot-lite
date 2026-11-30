import { describe, it, expect } from 'vitest';
import { buildCodexArgs } from '../src/connectors/codexConnector.js';

describe('buildCodexArgs service tier', () => {
  it('siempre fija service_tier=default, sin importar el esfuerzo', () => {
    const args = buildCodexArgs({ workspace: '/tmp/x', prompt: 'hola', effort: 'high' });
    const i = args.indexOf('service_tier=default');
    expect(i).toBeGreaterThan(0);
    expect(args[i - 1]).toBe('-c');
  });
});
