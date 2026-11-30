import { createHmac, randomBytes } from 'node:crypto';
import { appendFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

// Registro de decisiones del bucle. Cada línea lleva un HMAC encadenado con la anterior.
// La clave vive fuera del repo (~/.omnipilot/ledger.key, 0600): sin ella no se puede reescribir la cadena.
export const GENESIS = '0'.repeat(64);
export const DEFAULT_LEDGER_KEY_FILE = join(homedir(), '.omnipilot', 'ledger.key');

export async function loadLedgerKey(keyFile = DEFAULT_LEDGER_KEY_FILE) {
  try {
    const key = (await readFile(keyFile, 'utf8')).trim();
    if (/^[a-f0-9]{64}$/.test(key)) return key;
    throw new Error('clave del registro con formato inválido');
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  const key = randomBytes(32).toString('hex');
  await mkdir(dirname(keyFile), { recursive: true, mode: 0o700 });
  await writeFile(keyFile, `${key}\n`, { mode: 0o600 });
  return key;
}

export function hashEntry(entry, prev, key) {
  return createHmac('sha256', key).update(`${prev}\n${JSON.stringify(entry)}`).digest('hex');
}

// Lee la última línea. Solo un archivo inexistente equivale a registro vacío; cualquier otro problema detiene el bucle.
async function lastHash(file) {
  let text;
  try {
    text = await readFile(file, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return GENESIS;
    throw error;
  }
  const lines = text.split('\n').filter(Boolean);
  if (!lines.length) return GENESIS;
  const rec = JSON.parse(lines[lines.length - 1]);
  if (typeof rec.hash !== 'string') throw new Error('registro corrupto: falta hash en la última línea');
  return rec.hash;
}

export async function appendLedger(file, entry, { keyFile = DEFAULT_LEDGER_KEY_FILE } = {}) {
  const key = await loadLedgerKey(keyFile);
  const prev = await lastHash(file);
  const hash = hashEntry(entry, prev, key);
  await mkdir(dirname(file), { recursive: true });
  await appendFile(file, `${JSON.stringify({ entry, prev, hash })}\n`, { mode: 0o600 });
  return hash;
}

export function verifyLedgerText(text = '', { key }) {
  if (!key) throw new Error('verifyLedgerText requiere la clave');
  const lines = String(text).split('\n').filter(Boolean);
  let prev = GENESIS;
  for (let i = 0; i < lines.length; i += 1) {
    let rec;
    try {
      rec = JSON.parse(lines[i]);
    } catch {
      return { ok: false, brokenAt: i, reason: 'JSON inválido' };
    }
    if (rec.prev !== prev || hashEntry(rec.entry, prev, key) !== rec.hash) return { ok: false, brokenAt: i };
    prev = rec.hash;
  }
  return { ok: true, count: lines.length };
}
