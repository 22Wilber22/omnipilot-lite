import { describe, it, expect } from 'vitest';
import { evaluateCandidate, changedFilesFromPatch } from '../src/selfimprove/gate.js';

describe('evaluateCandidate', () => {
  it('rechaza cualquier cambio en zona protegida, sin reintentar', () => {
    const out = evaluateCandidate({ changedFiles: ['server/src/index.js'], runCompleted: true, attempt: 1, maxAttempts: 3 });
    expect(out.decision).toBe('reject');
    expect(out.reasons[0]).toMatch(/zona_protegida/);
  });

  it('reintenta si la ejecución falla y quedan intentos', () => {
    const out = evaluateCandidate({ changedFiles: ['README.md'], runCompleted: false, errorText: 'build roto', attempt: 1, maxAttempts: 2 });
    expect(out.decision).toBe('retry');
  });

  it('rechaza al agotar intentos', () => {
    const out = evaluateCandidate({ changedFiles: ['README.md'], runCompleted: false, attempt: 2, maxAttempts: 2 });
    expect(out.decision).toBe('reject');
  });

  it('nunca mergea: con pruebas aprobadas y archivos permitidos pide revisión humana', () => {
    const out = evaluateCandidate({ changedFiles: ['web/src/components/TaskView.jsx'], runCompleted: true, attempt: 1, maxAttempts: 2 });
    expect(out.decision).toBe('ready_for_review');
  });

  it('rechaza demasiados archivos', () => {
    const files = ['a.js', 'b.js', 'c.js', 'd.js', 'e.js', 'f.js'];
    expect(evaluateCandidate({ changedFiles: files, runCompleted: true, maxFiles: 5 }).decision).toBe('reject');
  });
});

describe('changedFilesFromPatch', () => {
  it('extrae rutas de un diff', () => {
    const patch = 'diff --git a/web/x.jsx b/web/x.jsx\nindex 1..2\n--- a/web/x.jsx\n+++ b/web/x.jsx\n';
    expect(changedFilesFromPatch(patch)).toEqual(['web/x.jsx']);
  });
});
