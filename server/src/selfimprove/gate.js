import { isProtectedPath } from '../security/protectedPaths.js';

// Decide qué hacer con un intento de auto-mejora. Nunca mergea: el máximo es ready_for_review.
// decision: 'retry' (reintentar con feedback), 'reject' (descartar), 'ready_for_review' (esperar a una persona).
// Veredicto del revisor: la primera línea no vacía debe ser "VEREDICTO: APROBADO" o "VEREDICTO: CORREGIR".
// Devuelve 'APROBADO', 'CORREGIR' o null si no hay una línea válida.
export function parseReviewVerdict(text = '') {
  const first = String(text).split('\n').map(line => line.trim()).find(line => line.length > 0) ?? '';
  const match = /^VEREDICTO:\s*(APROBADO|CORREGIR)\s*$/i.exec(first);
  return match ? match[1].toUpperCase() : null;
}

// Veredicto válido de un texto de revisión, o null. Reglas:
// - CORREGIR necesita una línea DEFECTO concreta.
// - APROBADO no puede venir con DEFECTO (contradictorio).
export function reviewVerdictFromText(text = '') {
  const verdict = parseReviewVerdict(text);
  const defect = parseReviewDefect(text);
  if (verdict === 'CORREGIR') return defect ? 'CORREGIR' : null;
  if (verdict === 'APROBADO') return defect ? null : 'APROBADO';
  return null;
}

// Defecto concreto que nombra el revisor en una línea "DEFECTO: ..." (cadena vacía si no hay ninguna).
export function parseReviewDefect(text = '') {
  const line = String(text).split('\n').map(l => l.trim()).find(l => /^DEFECTO:\s*\S/i.test(l)) ?? '';
  return line.replace(/^DEFECTO:\s*/i, '').slice(0, 200);
}

// testsPassed debe ser true para llegar a ready_for_review: null o false significan que las pruebas no pasaron o no corrieron.
// review: { present, verdict, text }. Si el plan tiene paso de revisión, su veredicto debe ser APROBADO.
export function evaluateCandidate({ changedFiles = [], runCompleted = false, errorText = '', attempt = 1, maxAttempts = 2, maxFiles = 5, secretHits = 0, testsPassed = null, testErrorText = '', review = { present: false, verdict: null, text: '' } } = {}) {
  const protectedHits = changedFiles.filter(isProtectedPath);
  if (protectedHits.length) {
    return { decision: 'reject', reasons: [`zona_protegida: ${protectedHits.join(', ')}`] };
  }
  if (secretHits > 0) {
    return { decision: 'reject', reasons: [`posible secreto en el parche (${secretHits} coincidencia(s))`] };
  }
  if (changedFiles.length > maxFiles) {
    return { decision: 'reject', reasons: [`demasiados archivos (${changedFiles.length} > ${maxFiles})`] };
  }
  if (!runCompleted) {
    const reason = errorText || 'la ejecución no terminó bien';
    return attempt < maxAttempts
      ? { decision: 'retry', reasons: [reason] }
      : { decision: 'reject', reasons: [`agotados ${maxAttempts} intentos: ${reason}`] };
  }
  if (changedFiles.length === 0) {
    return attempt < maxAttempts
      ? { decision: 'retry', reasons: ['sin cambios en el repositorio'] }
      : { decision: 'reject', reasons: ['sin cambios tras agotar los intentos'] };
  }
  if (testsPassed !== true) {
    const reason = testErrorText || 'pruebas no aprobadas';
    return attempt < maxAttempts
      ? { decision: 'retry', reasons: [reason] }
      : { decision: 'reject', reasons: [`agotados ${maxAttempts} intentos: ${reason}`] };
  }
  if (review.present && review.verdict !== 'APROBADO') {
    const detail = review.verdict === 'CORREGIR'
      ? `el revisor pide corregir: ${review.text}`
      : `el revisor no dio veredicto válido: ${review.text || 'sin texto'}`;
    return attempt < maxAttempts
      ? { decision: 'retry', reasons: [detail] }
      : { decision: 'reject', reasons: [`agotados ${maxAttempts} intentos: ${detail}`] };
  }
  return { decision: 'ready_for_review', reasons: [`${changedFiles.length} archivo(s), pruebas, build y revisión aprobados`] };
}

// Lista los archivos de un diff unificado (líneas "diff --git a/x b/x").
export function changedFilesFromPatch(patch = '') {
  const files = new Set();
  for (const line of String(patch).split('\n')) {
    const match = /^diff --git a\/(.+?) b\/(.+)$/.exec(line);
    if (match) files.add(match[2]);
  }
  return [...files];
}

// Patrones de secretos comunes. Solo se revisan las líneas añadidas del diff.
const SECRET_PATTERNS = [
  /AKIA[0-9A-Z]{16}/,
  /-----BEGIN (RSA |OPENSSH |EC |DSA |)?PRIVATE KEY-----/,
  /gh[pousr]_[A-Za-z0-9]{30,}/,
  /sk-[A-Za-z0-9_-]{20,}/,
  /xox[abprs]-[A-Za-z0-9-]{10,}/,
  /(api[_-]?key|secret|token|password|authorization)\s*[:=]\s*(['"]?)[^\s'"]{12,}/i,
  /Bearer\s+[A-Za-z0-9._~+/=-]{16,}/i,
  /AIza[0-9A-Za-z_-]{35}/,
  /github_pat_[A-Za-z0-9_]{20,}/,
  /X-Omni-Token/i,
];

// true si una línea de texto coincide con algún patrón de secreto (no devuelve el valor).
export function containsSecretPattern(line = '') {
  return SECRET_PATTERNS.some(re => re.test(line));
}

// Devuelve las líneas añadidas que parecen secretos (sin mostrar el valor).
export function scanPatchForSecrets(patch = '') {
  const hits = [];
  for (const line of String(patch).split('\n')) {
    if (!line.startsWith('+') || line.startsWith('+++')) continue;
    if (line.includes('[REDACTED]')) {
      hits.push('línea añadida redactada por la API (posible secreto)');
      continue;
    }
    if (SECRET_PATTERNS.some(re => re.test(line))) hits.push('línea añadida con patrón de secreto');
  }
  return hits;
}
