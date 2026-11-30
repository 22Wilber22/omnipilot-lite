import { describe, it, expect } from 'vitest';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { evaluateCandidate, scanPatchForSecrets } from '../src/selfimprove/gate.js';
import { appendLedger, verifyLedgerText } from '../src/selfimprove/ledger.js';

describe('escaneo de secretos', () => {
  it('detecta una clave añadida en el parche', () => {
    const patch = '+++ b/x.js\n+const key = "AKIAABCDEFGHIJKLMNOP";\n';
    expect(scanPatchForSecrets(patch).length).toBe(1);
  });

  it('ignora líneas eliminadas y cabeceras', () => {
    const patch = '--- a/x.js\n-const key = "AKIAABCDEFGHIJKLMNOP";\n';
    expect(scanPatchForSecrets(patch)).toEqual([]);
  });

  it('la compuerta rechaza un parche con secreto', () => {
    const out = evaluateCandidate({ changedFiles: ['README.md'], runCompleted: true, secretHits: 1 });
    expect(out.decision).toBe('reject');
  });
});

describe('registro encadenado', () => {
  it('encadena entradas y verifica el archivo', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'omni-ledger-'));
    const file = join(dir, 'ledger.jsonl');
    try {
      await appendLedger(file, { task: 'a', decision: 'retry' });
      await appendLedger(file, { task: 'a', decision: 'ready_for_review' });
      const text = await readFile(file, 'utf8');
      expect(verifyLedgerText(text)).toEqual({ ok: true, count: 2 });
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('detecta una entrada editada', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'omni-ledger-'));
    const file = join(dir, 'ledger.jsonl');
    try {
      await appendLedger(file, { task: 'a', decision: 'retry' });
      await appendLedger(file, { task: 'a', decision: 'ready_for_review' });
      const text = (await readFile(file, 'utf8')).replace('"retry"', '"ready_for_review"');
      await writeFile(file, text);
      expect(verifyLedgerText(text).ok).toBe(false);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
