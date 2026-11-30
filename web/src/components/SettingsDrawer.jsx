import { useEffect } from 'react';
import { IconClose } from './Icons.jsx';
import RoleSelect from './RoleSelect.jsx';
import SkillCard from './SkillCard.jsx';
import { StatusBadge } from './UiPrimitives.jsx';

const NEXT_STATUS = {
  suggested: 'installed',
  installed: 'active',
  active: 'suggested',
};

// Lista dinámica: cada IA del orquestador aparece aquí con su nivel de uso.
const USAGE_PROVIDERS = [
  { id: 'codex', label: 'Codex' },
  { id: 'antigravity', label: 'Antigravity' },
  { id: 'claude', label: 'Claude' },
];
const USAGE_OPTIONS = [
  { value: 'minimo', label: 'Mínimo' },
  { value: 'bajo', label: 'Bajo' },
  { value: 'medio', label: 'Medio' },
  { value: 'alto', label: 'Alto' },
  { value: 'maximo', label: 'Máximo' },
];
const BUDGET_OPTIONS = [10000, 20000, 40000, 80000];

export default function SettingsDrawer({
  open, onClose,
  token, setToken, mode, setMode,
  diagnostics, onCheckConnection, onDisconnect,
  roles, setRoles,
  skills, setSkills,
  usageLevels, setUsageLevels,
  budgets, setBudgets,
  chatSettings, availableModels, onUpdateChatSettings,
  busy, error,
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const codexOk = Boolean(diagnostics?.codex?.available);
  const agyOk = Boolean(diagnostics?.antigravity?.available);

  const cycleSkill = (id) => {
    if (id === 'orchestrator-driven-development') return;
    setSkills(prev => prev.map(s => (s.id === id ? { ...s, status: NEXT_STATUS[s.status] } : s)));
  };

  return (
    <div className="drawer-backdrop" onClick={onClose} role="presentation">
      <aside
        className="drawer-panel"
        role="dialog"
        aria-modal="true"
        aria-label="Ajustes del orquestador"
        onClick={e => e.stopPropagation()}
      >
        <div className="drawer-head">
          <div>
            <h2>Ajustes</h2>
            <p className="muted">Conexión local, proveedores, roles, skills y uso de IA.</p>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Cerrar ajustes">
            <IconClose />
          </button>
        </div>

        <div className="drawer-body">
          <section className="settings-block">
            <h3>A. Conexión local</h3>
            <label htmlFor="settings-token">Token de sesión local (solo en memoria de esta pestaña)</label>
            <div className="row-gap">
              <input
                id="settings-token"
                type="password"
                value={token}
                onChange={e => setToken(e.target.value)}
                placeholder="Pega el token impreso en la terminal"
                autoComplete="off"
              />
              <button type="button" className="primary sm" onClick={onCheckConnection} disabled={!token.trim() || busy}>
                {busy ? 'Verificando...' : 'Verificar'}
              </button>
              {diagnostics && (
                <button type="button" className="secondary sm" onClick={onDisconnect} disabled={busy}>
                  Desconectar
                </button>
              )}
            </div>
            <p className="muted">Tu sesión se conserva mientras esta pestaña permanezca abierta. Si reinicias el servidor, necesitarás un token nuevo.</p>
            {error && <p className="error" role="alert">{error}</p>}
          </section>

          <section className="settings-block">
            <h3>B. Proveedores</h3>
            <div className="kv-list">
              <div className="kv-row">
                <div><strong>Codex</strong><span className="muted"> · Implementación y corrección</span></div>
                <StatusBadge variant={diagnostics ? (codexOk ? 'ok' : 'fail') : 'wait'}>
                  {diagnostics ? (codexOk ? 'Disponible' : 'Sin conexión') : 'Sin verificar'}
                </StatusBadge>
              </div>
              <div className="kv-row">
                <div><strong>Antigravity</strong><span className="muted"> · Planificación y revisión</span></div>
                <StatusBadge variant={diagnostics ? (agyOk ? 'ok' : 'wait') : 'wait'}>
                  {diagnostics ? (agyOk ? 'Disponible' : 'Fallback a Codex') : 'Sin verificar'}
                </StatusBadge>
              </div>
              <div className="kv-row muted-row">
                <div><strong>IA local</strong><span className="muted"> · Modelos locales</span></div>
                <StatusBadge variant="wait">Próximamente</StatusBadge>
              </div>
            </div>
          </section>

          <section className="settings-block">
            <h3>Conversación</h3>
            <div className="kv-list">
              <div className="kv-row">
                <label htmlFor="chat-provider">Modelo de conversación</label>
                <select
                  id="chat-provider"
                  value={chatSettings?.chatModel ? `agy:${chatSettings.chatModel}` : (chatSettings?.chatProvider || 'auto')}
                  onChange={e => {
                    const val = e.target.value;
                    if (val.startsWith('agy:')) {
                      onUpdateChatSettings({ chatProvider: 'antigravity', chatModel: val.slice(4) });
                    } else {
                      onUpdateChatSettings({ chatProvider: val, chatModel: null });
                    }
                  }}
                  disabled={!diagnostics || busy}
                >
                  <option value="auto">Automático rápido</option>
                  <option value="antigravity">Antigravity (predeterminado)</option>
                  {(availableModels?.antigravity ?? []).map(m => (
                    <option key={m} value={`agy:${m}`}>Antigravity · {m}</option>
                  ))}
                  <option value="codex">Codex (read-only)</option>
                  <option value="claude">Claude (orquestador, sin herramientas)</option>
                </select>
              </div>
              <div className="kv-row">
                <label htmlFor="token-level">Uso de tokens</label>
                <select
                  id="token-level"
                  value={chatSettings?.tokenLevel || 'low'}
                  onChange={e => onUpdateChatSettings({ tokenLevel: e.target.value })}
                  disabled={!diagnostics || busy}
                >
                  <option value="low">Bajo (respuestas cortas, plan de hasta 3 pasos)</option>
                  <option value="medium">Medio (hasta 180 palabras, plan de hasta 5 pasos)</option>
                  <option value="high">Alto (hasta 320 palabras, plan de hasta 8 pasos)</option>
                </select>
              </div>
            </div>
            <p className="muted" style={{ marginTop: 8 }}>
              Usado solo en conversación normal (solo lectura). Implementación y revisión conservan sus agentes.
            </p>
          </section>

          <section className="settings-block">
            <h3>C. Roles del orquestador</h3>
            <div className="kv-list">
              <RoleSelect
                id="role-plan"
                label="Planificación"
                value={roles.plan}
                onChange={v => setRoles(r => ({ ...r, plan: v }))}
                options={[
                  { value: 'antigravity', label: 'Antigravity' },
                  { value: 'codex', label: 'Codex' },
                ]}
                note={diagnostics && !agyOk ? 'Antigravity no detectado aún (hará fallback si no está disponible).' : ''}
              />
              <RoleSelect
                id="role-implement"
                label="Implementación"
                value={roles.implement}
                onChange={v => setRoles(r => ({ ...r, implement: v }))}
                options={[{ value: 'codex', label: 'Codex' }]}
                note="Antigravity solo opera en modo lectura (--mode plan)."
              />
              <RoleSelect
                id="role-review"
                label="Revisión"
                value={roles.review}
                onChange={v => setRoles(r => ({ ...r, review: v }))}
                options={[
                  { value: 'antigravity', label: 'Antigravity' },
                  { value: 'codex-readonly', label: 'Codex (solo lectura)' },
                ]}
              />
              <RoleSelect
                id="role-fix"
                label="Corrección"
                value={roles.fix}
                onChange={v => setRoles(r => ({ ...r, fix: v }))}
                options={[{ value: 'codex', label: 'Codex' }]}
              />
              <RoleSelect
                id="role-verify"
                label="Verificación"
                lockedText="Pruebas locales fijas — no editable"
              />
            </div>
            <p className="muted" style={{ marginTop: 10 }}>
              La aplicación de estos roles a futuras ejecuciones se conectará al backend en el siguiente sprint.
            </p>
          </section>

          <section className="settings-block">
            <h3>D. Skills sugeridas</h3>
            <p className="muted">Pulsa una skill opcional para cambiar su estado. ODD permanece siempre activa.</p>
            <div className="skills-stack">
              {skills.map(skill => (
                <SkillCard key={skill.id} skill={skill} onToggle={cycleSkill} />
              ))}
            </div>
            <p className="muted" style={{ marginTop: 8 }}>
              Una skill activa añade reglas breves al contexto del agente; no descarga archivos todavía.
            </p>
          </section>

          <section className="settings-block">
            <h3>E. Uso de IA</h3>
            <div className="kv-list">
              {USAGE_PROVIDERS.map(({ id, label }) => (
                <div className="kv-row" key={id}>
                  <label htmlFor={`usage-${id}`}>{label}</label>
                  <select
                    id={`usage-${id}`}
                    value={chatSettings?.usageLevels?.[id] ?? 'bajo'}
                    onChange={e => onUpdateChatSettings({ usageLevels: { [id]: e.target.value } })}
                    disabled={!diagnostics || busy}
                  >
                    {USAGE_OPTIONS.map(opt => <option key={opt.value} value={opt.value}>{opt.label}</option>)}
                  </select>
                </div>
              ))}
              <div className="kv-row">
                <label htmlFor="budget-codex">Presupuesto local · Codex</label>
                <select
                  id="budget-codex"
                  value={chatSettings?.providers?.codex?.tokenBudget ?? budgets.codex}
                  onChange={e => {
                    const tokenBudget = Number(e.target.value);
                    setBudgets(b => ({ ...b, codex: tokenBudget }));
                    onUpdateChatSettings({ providers: { codex: { tokenBudget } } });
                  }}
                  disabled={!diagnostics || busy}
                >
                  {BUDGET_OPTIONS.map(n => <option key={n} value={n}>{n.toLocaleString()} tokens</option>)}
                </select>
              </div>
              <div className="kv-row">
                <label htmlFor="enable-codex">Codex habilitado</label>
                <input
                  id="enable-codex"
                  type="checkbox"
                  checked={chatSettings?.providers?.codex?.enabled !== false}
                  onChange={e => onUpdateChatSettings({ providers: { codex: { enabled: e.target.checked } } })}
                  disabled={!diagnostics || busy}
                />
              </div>
              <div className="kv-row">
                <label htmlFor="rate-codex">Tarifa Codex (USD / 1k tokens)</label>
                <input
                  id="rate-codex"
                  type="number"
                  min="0"
                  step="0.001"
                  value={chatSettings?.providers?.codex?.usdPer1kTokens ?? 0}
                  onChange={e => onUpdateChatSettings({ providers: { codex: { usdPer1kTokens: Math.max(0, Number(e.target.value) || 0) } } })}
                  disabled={!diagnostics || busy}
                />
              </div>
              <div className="kv-row">
                <label htmlFor="budget-agy">Presupuesto local · Antigravity</label>
                <select
                  id="budget-agy"
                  value={chatSettings?.providers?.antigravity?.tokenBudget ?? budgets.antigravity}
                  onChange={e => {
                    const tokenBudget = Number(e.target.value);
                    setBudgets(b => ({ ...b, antigravity: tokenBudget }));
                    onUpdateChatSettings({ providers: { antigravity: { tokenBudget } } });
                  }}
                  disabled={!diagnostics || busy}
                >
                  {BUDGET_OPTIONS.map(n => <option key={n} value={n}>{n.toLocaleString()} tokens</option>)}
                </select>
              </div>
              <div className="kv-row">
                <label htmlFor="enable-agy">Antigravity habilitado</label>
                <input
                  id="enable-agy"
                  type="checkbox"
                  checked={chatSettings?.providers?.antigravity?.enabled !== false}
                  onChange={e => onUpdateChatSettings({ providers: { antigravity: { enabled: e.target.checked } } })}
                  disabled={!diagnostics || busy}
                />
              </div>
              <div className="kv-row">
                <label htmlFor="rate-agy">Tarifa Antigravity (USD / 1k tokens)</label>
                <input
                  id="rate-agy"
                  type="number"
                  min="0"
                  step="0.001"
                  value={chatSettings?.providers?.antigravity?.usdPer1kTokens ?? 0}
                  onChange={e => onUpdateChatSettings({ providers: { antigravity: { usdPer1kTokens: Math.max(0, Number(e.target.value) || 0) } } })}
                  disabled={!diagnostics || busy}
                />
              </div>
              <div className="kv-row">
                <label htmlFor="run-budget-usd">Tope por ejecución (USD, opcional)</label>
                <input
                  id="run-budget-usd"
                  type="number"
                  min="0.01"
                  max="100"
                  step="0.05"
                  placeholder="Sin tope"
                  value={chatSettings?.runBudgetUsd ?? ''}
                  onChange={e => {
                    const raw = e.target.value;
                    onUpdateChatSettings({ runBudgetUsd: raw === '' ? null : Number(raw) });
                  }}
                  disabled={!diagnostics || busy}
                />
              </div>
            </div>
            <p className="muted" style={{ marginTop: 8 }}>
              Límite local de OmniPilot por ejecución; no representa saldo ni cuota restante de tu cuenta.
            </p>
          </section>

          <details className="fold-block">
            <summary>F. Configuración avanzada</summary>
            <div className="kv-list" style={{ marginTop: 12 }}>
              <div className="kv-row">
                <label htmlFor="adv-mode">Modo de ejecución</label>
                <select id="adv-mode" value={mode} onChange={e => setMode(e.target.value)}>
                  <option value="codex">Ejecución local real (Codex)</option>
                  <option value="demo">Modo demostración (simulado)</option>
                </select>
              </div>
              <p className="muted">
                Timeout, aprobación humana, verificación fija y límites de sandbox permanecen siempre activos y no son desactivables.
              </p>
            </div>
          </details>
        </div>
      </aside>
    </div>
  );
}
