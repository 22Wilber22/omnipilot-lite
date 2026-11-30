import { describe, it, expect } from 'vitest';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { evaluateCandidate, scanPatchForSecrets } from '../src/selfimprove/gate.js';
import { appendLedger, hashEntry, loadLedgerKey, verifyLedgerText, GENESIS } from '../src/selfimprove/ledger.js';

async function tempDir() {
  return mkdtemp(join(tmpdir(), 'omni-ledger-'));
}

describe('escaneo de secretos', () => {
  it('detecta una clave añadida en el parche', () => {
    expect(scanPatchForSecrets('+++ b/x.js\n+const key = "AKIAABCDEFGHIJKLMNOP";\n').length).toBe(1);
  });

  it('detecta secretos sin comillas', () => {
    expect(scanPatchForSecrets('+++ b/.env\n+API_KEY=abcdefghijklmnop\n').length).toBe(1);
    expect(scanPatchForSecrets('+++ b/x.js\n+Authorization: Bearer abcdefghijklmnopqrst\n').length).toBe(1);
  });

  it('un parche ya redactado por la API se rechaza', () => {
    const hits = scanPatchForSecrets('+++ b/x.js\n+const api_key = "[REDACTED]";\n');
    expect(hits.length).toBe(1);
    expect(evaluateCandidate({ changedFiles: ['x.js'], runCompleted: true, secretHits: hits.length }).decision).toBe('reject');
  });

  it('ignora líneas eliminadas y cabeceras', () => {
    expect(scanPatchForSecrets('--- a/x.js\n-const key = "AKIAABCDEFGHIJKLMNOP";\n')).toEqual([]);
  });
});

describe('registro encadenado con clave', () => {
  it('encadena entradas y verifica con la clave', async () => {
    const dir = await tempDir();
    const file = join(dir, 'ledger.jsonl');
    const keyFile = join(dir, 'key');
    try {
      await appendLedger(file, { task: 'a', decision: 'retry' }, { keyFile });
      await appendLedger(file, { task: 'a', decision: 'ready_for_review' }, { keyFile });
      const key = await loadLedgerKey(keyFile);
      expect(verifyLedgerText(await readFile(file, 'utf8'), { key })).toEqual({ ok: true, count: 2 });
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('detecta una entrada editada', async () => {
    const dir = await tempDir();
    const file = join(dir, 'ledger.jsonl');
    const keyFile = join(dir, 'key');
    try {
      await appendLedger(file, { task: 'a', decision: 'retry' }, { keyFile });
      await appendLedger(file, { task: 'a', decision: 'ready_for_review' }, { keyFile });
      const key = await loadLedgerKey(keyFile);
      const text = (await readFile(file, 'utf8')).replace('"retry"', '"ready_for_review"');
      expect(verifyLedgerText(text, { key }).ok).toBe(false);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('quien no tiene la clave no puede recalcular la cadena', async () => {
    const dir = await tempDir();
    const file = join(dir, 'ledger.jsonl');
    const keyFile = join(dir, 'key');
    try {
      await appendLedger(file, { task: 'a', decision: 'retry' }, { keyFile });
      const key = await loadLedgerKey(keyFile);
      const forged = { entry: { task: 'a', decision: 'ready_for_review' }, prev: GENESIS };
      forged.hash = hashEntry(forged.entry, forged.prev, 'clave-falsa-'.padEnd(64, '0'));
      await writeFile(file, `${JSON.stringify(forged)}\n`);
      expect(verifyLedgerText(await readFile(file, 'utf8'), { key }).ok).toBe(false);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('una línea JSON inválida devuelve error, no excepción', () => {
    const out = verifyLedgerText('{no es json\n', { key: 'a'.repeat(64) });
    expect(out.ok).toBe(false);
    expect(out.brokenAt).toBe(0);
  });

  it('un registro corrupto no se reinicia en silencio', async () => {
    const dir = await tempDir();
    const file = join(dir, 'ledger.jsonl');
    const keyFile = join(dir, 'key');
    try {
      await writeFile(file, '{corrupto\n');
      await expect(appendLedger(file, { task: 'a' }, { keyFile })).rejects.toThrow();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
