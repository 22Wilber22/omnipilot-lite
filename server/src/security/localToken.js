import { randomBytes } from 'node:crypto';
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

export const DEFAULT_TOKEN_FILE = join(homedir(), '.omnipilot', 'token');

// Devuelve el token local. Reutiliza el del archivo (permisos 0600) para que no cambie en cada reinicio.
export function loadOrCreateLocalToken({ env = process.env, tokenFile = DEFAULT_TOKEN_FILE } = {}) {
  if (env.OMNIPILOT_TOKEN && /^[a-f0-9]{32,}$/.test(env.OMNIPILOT_TOKEN)) return env.OMNIPILOT_TOKEN;
  try {
    const saved = readFileSync(tokenFile, 'utf8').trim();
    if (/^[a-f0-9]{64}$/.test(saved)) return saved;
  } catch {
    // Sin archivo: se crea uno nuevo abajo.
  }
  const token = randomBytes(32).toString('hex');
  mkdirSync(dirname(tokenFile), { recursive: true, mode: 0o700 });
  writeFileSync(tokenFile, `${token}\n`, { mode: 0o600 });
  chmodSync(tokenFile, 0o600);
  return token;
}
