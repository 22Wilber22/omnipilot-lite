import { describe, it, expect } from 'vitest';
import { evaluateCandidate, changedFilesFromPatch, parseReviewVerdict, parseReviewDefect, reviewVerdictFromText } from '../src/selfimprove/gate.js';

const ok = { present: true, verdict: 'APROBADO', text: '' };
const fix = { present: true, verdict: 'CORREGIR', text: 'falta cubrir el caso vacío' };
const noVerdict = { present: true, verdict: null, text: 'respuesta sin línea VEREDICTO' };

describe('parseReviewDefect', () => {
  it('lee la línea DEFECTO y devuelve vacío si no existe', () => {
    expect(parseReviewDefect('VEREDICTO: CORREGIR\nDEFECTO: falta el caso vacío')).toBe('falta el caso vacío');
    expect(parseReviewDefect('VEREDICTO: CORREGIR\nmotivos sin etiqueta')).toBe('');
    expect(parseReviewDefect('VEREDICTO: APROBADO')).toBe('');
  });
});

describe('parseReviewVerdict', () => {
  it('lee la primera línea no vacía', () => {
    expect(parseReviewVerdict('\n  VEREDICTO: APROBADO\nTodo bien')).toBe('APROBADO');
    expect(parseReviewVerdict('VEREDICTO: CORREGIR\nmotivos')).toBe('CORREGIR');
  });

  it('no acepta veredicto fuera de la primera línea ni texto inventado', () => {
    expect(parseReviewVerdict('Tal vez.\nVEREDICTO: APROBADO')).toBeNull();
    expect(parseReviewVerdict('VEREDICTO: quizá')).toBeNull();
    expect(parseReviewVerdict('')).toBeNull();
  });
});

describe('veredicto del revisor en la compuerta', () => {
  const base = { changedFiles: ['README.md'], runCompleted: true, testsPassed: true, attempt: 1, maxAttempts: 2 };

  it('CORREGIR no llega a ready_for_review y reintenta con el motivo', () => {
    const out = evaluateCandidate({ ...base, review: fix });
    expect(out.decision).toBe('retry');
    expect(out.reasons[0]).toMatch(/falta cubrir/);
  });

  it('CORREGIR en el último intento rechaza', () => {
    expect(evaluateCandidate({ ...base, attempt: 2, review: fix }).decision).toBe('reject');
  });

  it('revisión sin veredicto válido no aprueba', () => {
    expect(evaluateCandidate({ ...base, review: noVerdict }).decision).toBe('retry');
  });

  it('APROBADO con pruebas y archivos correctos sí llega a ready_for_review', () => {
    expect(evaluateCandidate({ ...base, review: ok }).decision).toBe('ready_for_review');
  });

  it('si el plan no tiene revisión, no bloquea', () => {
    expect(evaluateCandidate({ ...base }).decision).toBe('ready_for_review');
  });
});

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
    const out = evaluateCandidate({ changedFiles: ['web/src/components/TaskView.jsx'], runCompleted: true, attempt: 1, maxAttempts: 2, testsPassed: true });
    expect(out.decision).toBe('ready_for_review');
  });

  it('sin pruebas aprobadas no llega a ready_for_review, aunque el build haya pasado', () => {
    const out = evaluateCandidate({ changedFiles: ['README.md'], runCompleted: true, attempt: 1, maxAttempts: 2, testsPassed: false, testErrorText: 'test falló: 2 pruebas' });
    expect(out.decision).toBe('retry');
    expect(out.reasons[0]).toMatch(/2 pruebas/);
  });

  it('si las pruebas fallan en el último intento, rechaza', () => {
    const out = evaluateCandidate({ changedFiles: ['README.md'], runCompleted: true, attempt: 2, maxAttempts: 2, testsPassed: false });
    expect(out.decision).toBe('reject');
  });

  it('si no se ejecutaron pruebas (testsPassed omitido) no pide revisión', () => {
    const out = evaluateCandidate({ changedFiles: ['README.md'], runCompleted: true, attempt: 2, maxAttempts: 2 });
    expect(out.decision).toBe('reject');
  });

  it('pruebas omitidas con intentos restantes reintenta', () => {
    const out = evaluateCandidate({ changedFiles: ['README.md'], runCompleted: true, attempt: 1, maxAttempts: 2 });
    expect(out.decision).toBe('retry');
    expect(out.reasons[0]).toBe('pruebas no aprobadas');
  });

  it('un testsPassed truthy pero no booleano no cuenta como aprobado', () => {
    for (const value of ['true', 1, {}]) {
      const out = evaluateCandidate({ changedFiles: ['README.md'], runCompleted: true, attempt: 2, maxAttempts: 2, testsPassed: value });
      expect(out.decision).toBe('reject');
    }
  });

  it('un secreto rechaza aunque las pruebas hayan pasado, sin reintentar', () => {
    const out = evaluateCandidate({ changedFiles: ['README.md'], runCompleted: true, attempt: 1, maxAttempts: 3, testsPassed: true, secretHits: 1 });
    expect(out.decision).toBe('reject');
    expect(out.reasons[0]).toMatch(/secreto/);
  });

  it('sin cambios reintenta en intentos previos y rechaza en el último', () => {
    expect(evaluateCandidate({ changedFiles: [], runCompleted: true, attempt: 1, maxAttempts: 2, testsPassed: true }).decision).toBe('retry');
    expect(evaluateCandidate({ changedFiles: [], runCompleted: true, attempt: 2, maxAttempts: 2, testsPassed: true }).decision).toBe('reject');
  });

  it('zona protegida gana aunque las pruebas hayan pasado', () => {
    const out = evaluateCandidate({ changedFiles: ['server/src/security/localToken.js'], runCompleted: true, attempt: 1, maxAttempts: 2, testsPassed: true });
    expect(out.decision).toBe('reject');
    expect(out.reasons[0]).toMatch(/zona_protegida/);
  });

  it('más de maxFiles rechaza aunque las pruebas hayan pasado', () => {
    const out = evaluateCandidate({ changedFiles: ['a.js', 'b.js', 'c.js', 'd.js', 'e.js', 'f.js'], runCompleted: true, attempt: 1, maxAttempts: 2, testsPassed: true });
    expect(out.decision).toBe('reject');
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

describe('reviewVerdictFromText', () => {
  it('APROBADO sin DEFECTO es válido', () => {
    expect(reviewVerdictFromText('VEREDICTO: APROBADO\nTodo bien')).toBe('APROBADO');
  });

  it('APROBADO con DEFECTO es contradictorio y no cuenta', () => {
    expect(reviewVerdictFromText('VEREDICTO: APROBADO\nDEFECTO: falta validar nulo')).toBeNull();
  });

  it('CORREGIR con DEFECTO cuenta; sin DEFECTO no', () => {
    expect(reviewVerdictFromText('VEREDICTO: CORREGIR\nDEFECTO: falta el caso vacío')).toBe('CORREGIR');
    expect(reviewVerdictFromText('VEREDICTO: CORREGIR\nmotivos sin etiqueta')).toBeNull();
  });
});
