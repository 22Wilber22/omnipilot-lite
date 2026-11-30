import { describe, it, expect } from 'vitest';
import { isProtectedPath } from '../src/security/protectedPaths.js';

describe('isProtectedPath', () => {
  it('marca las zonas protegidas', () => {
    expect(isProtectedPath('server/src/index.js')).toBe(true);
    expect(isProtectedPath('server/src/orchestrator/planExecutor.js')).toBe(true);
    expect(isProtectedPath('./AGENTS.md')).toBe(true);
    expect(isProtectedPath('server/src/security/workspaceGuard.js')).toBe(true);
  });

  it('no marca archivos normales', () => {
    expect(isProtectedPath('README.md')).toBe(false);
    expect(isProtectedPath('server/src/orchestrator/chatOrchestrator.js')).toBe(false);
  });
});
