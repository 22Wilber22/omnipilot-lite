import { createHash } from 'node:crypto';
import { appendFile, readFile } from 'node:fs/promises';

// Registro de decisiones del bucle. Cada línea guarda el hash de la anterior: si alguien edita
// una línea, la verificación falla en esa posición.
export const GENESIS = '0'.repeat(64);

export function hashEntry(entry, prev) {
  return createHash('sha256').update(`${prev}\n${JSON.stringify(entry)}`).digest('hex');
}

async function lastHash(file) {
  try {
    const lines = (await readFile(file, 'utf8')).split('\n').filter(Boolean);
    return lines.length ? JSON.parse(lines[lines.length - 1]).hash : GENESIS;
  } catch {
    return GENESIS;
  }
}

export async function appendLedger(file, entry) {
  const prev = await lastHash(file);
  const hash = hashEntry(entry, prev);
  await appendFile(file, `${JSON.stringify({ entry, prev, hash })}\n`, { mode: 0o600 });
  return hash;
}

export function verifyLedgerText(text = '') {
  const lines = String(text).split('\n').filter(Boolean);
  let prev = GENESIS;
  for (let i = 0; i < lines.length; i += 1) {
    const rec = JSON.parse(lines[i]);
    if (rec.prev !== prev || hashEntry(rec.entry, prev) !== rec.hash) return { ok: false, brokenAt: i };
    prev = rec.hash;
  }
  return { ok: true, count: lines.length };
}
