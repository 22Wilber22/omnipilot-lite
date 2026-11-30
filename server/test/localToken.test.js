import { describe, it, expect } from 'vitest';
import { mkdtemp, readFile, stat, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadOrCreateLocalToken } from '../src/security/localToken.js';

describe('loadOrCreateLocalToken', () => {
  it('crea el token con permisos 0600 y lo reutiliza', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'omni-token-'));
    const tokenFile = join(dir, 'sub', 'token');
    try {
      const first = loadOrCreateLocalToken({ env: {}, tokenFile });
      const second = loadOrCreateLocalToken({ env: {}, tokenFile });
      expect(first).toMatch(/^[a-f0-9]{64}$/);
      expect(second).toBe(first);
      const mode = (await stat(tokenFile)).mode & 0o777;
      expect(mode).toBe(0o600);
      expect((await readFile(tokenFile, 'utf8')).trim()).toBe(first);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('usa OMNIPILOT_TOKEN si está definido', () => {
    const token = 'a'.repeat(64);
    expect(loadOrCreateLocalToken({ env: { OMNIPILOT_TOKEN: token }, tokenFile: '/nonexistent/x' })).toBe(token);
  });

  it('reemplaza un archivo con contenido inválido', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'omni-token-'));
    const tokenFile = join(dir, 'token');
    try {
      await writeFile(tokenFile, 'no-es-un-token\n');
      const token = loadOrCreateLocalToken({ env: {}, tokenFile });
      expect(token).toMatch(/^[a-f0-9]{64}$/);
      expect(token).not.toBe('no-es-un-token');
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
