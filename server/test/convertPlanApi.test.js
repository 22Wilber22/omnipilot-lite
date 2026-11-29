import { describe, it, expect, afterEach } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../src/api/app.js';

let tempDirs = [];
let servers = [];

async function makeTempDir(prefix) {
  const dir = await mkdtemp(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  for (const s of servers) await new Promise(r => s.close(r));
  servers = [];
  for (const d of tempDirs) await rm(d, { recursive: true, force: true });
  tempDirs = [];
});

const planReply = {
  reply: 'Plan listo: revisar, implementar y verificar.',
  intent: 'ready-to-execute',
  actions: ['convert-to-task'],
  plan: {
    goal: 'Mejorar el README',
    steps: [
      { id: 's1', agent: 'antigravity', role: 'plan', task: 'Leer el README', depends_on: [], inputs: [], expected_output: 'propuesta' },
      { id: 's2', agent: 'codex', role: 'implement', task: 'Aplicar la propuesta', depends_on: ['s1'], inputs: [], expected_output: 'diff' },
      { id: 's3', agent: 'local-verifier', role: 'verify', task: 'Ejecutar test', depends_on: ['s2'], inputs: [], expected_output: 'resultado' },
    ],
    acceptance: 'test',
    risks: [],
  },
};

async function startApp() {
  const token = 'convert-plan-token';
  const workspacesDir = await makeTempDir('omnipilot-convert-ws-');
  const conversationsDir = await makeTempDir('omnipilot-convert-conv-');
  const fakeAgy = {
    async isAvailable() { return { available: true, version: 'agy-fake', error: null }; },
    async run() { return { ok: true, code: 0, status: 'SUCCESS', untrustedResponse: JSON.stringify(planReply), ms: 5, cancelled: false }; },
  };
  const fakeCodex = {
    async isAvailable() { return { available: false, version: null, error: 'no' }; },
    async run() { throw new Error('No debe llamarse'); },
  };
  const app = createApp({ token, port: 0, workspacesDir, conversationsDir, codex: fakeCodex, antigravity: fakeAgy, antigravityValidated: true });
  const server = await new Promise(resolve => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  servers.push(server);
  const base = `http://127.0.0.1:${server.address().port}`;
  const headers = { 'X-Omni-Token': token, 'Content-Type': 'application/json' };
  return { base, headers };
}

describe('convert-to-task con plan del orquestador (contrato validatePlan)', () => {
  it('un plan válido guardado en el chat crea el run pendiente; un plan inválido responde 400', async () => {
    const { base, headers } = await startApp();
    const conv = await (await fetch(`${base}/api/conversations`, { method: 'POST', headers })).json();
    await fetch(`${base}/api/conversations/${conv.id}/project-config`, {
      method: 'PUT', headers, body: JSON.stringify({ sourceType: 'template' }),
    });

    const chat = await (await fetch(`${base}/api/conversations/${conv.id}/messages`, {
      method: 'POST', headers,
      body: JSON.stringify({ text: 'Implementa un cambio pequeño en el README', intent: 'chat', orchestratorProvider: 'antigravity' }),
    })).json();
    expect(chat.reply.plan.steps).toHaveLength(3);

    // Plan válido: no debe rechazarse por el contrato de validatePlan.
    const ok = await fetch(`${base}/api/conversations/${conv.id}/convert-to-task`, {
      method: 'POST', headers, body: JSON.stringify({ mode: 'codex' }),
    });
    expect(ok.status).toBe(201);
    const converted = await ok.json();
    expect(converted.run.status).toBe('pending');
    expect(converted.reply.type).toBe('tarea');

    // Plan inválido enviado explícitamente: 400.
    const bad = await fetch(`${base}/api/conversations/${conv.id}/convert-to-task`, {
      method: 'POST', headers,
      body: JSON.stringify({ mode: 'codex', plan: { goal: 'x', steps: [{ id: 'a', agent: 'codex', role: 'verify', task: 'mal', depends_on: [] }] } }),
    });
    expect(bad.status).toBe(400);
    expect((await bad.json()).error).toBe('Plan inválido');
  });
});
