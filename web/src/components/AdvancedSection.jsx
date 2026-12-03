import ActiveTeamPanel from './ActiveTeamPanel.jsx';
import ProjectSelector from './ProjectSelector.jsx';
import { AdvancedPanel, SecondaryButton } from './WorkflowUi.jsx';

const ROLE_OPTIONS = [
  { value: 'auto', label: 'Automático' },
  { value: 'claude', label: 'Claude' },
  { value: 'codex', label: 'Codex' },
  { value: 'antigravity', label: 'Antigravity' },
];

const USAGE_OPTIONS = [
  { value: 'bajo', label: 'Bajo' },
  { value: 'medio', label: 'Medio' },
  { value: 'alto', label: 'Alto' },
];

const BUDGET_OPTIONS = [10000, 20000, 40000, 80000, 150000];

const TOKEN_LEVELS = [
  { value: 'min', label: 'Mínimo' },
  { value: 'low', label: 'Bajo' },
  { value: 'medium', label: 'Medio' },
  { value: 'max', label: 'Máximo' },
];

export default function AdvancedSection({
  diagnostics,
  run,
  events,
  activeAgent,
  chatSettings,
  savedProjectConfig,
  roles,
  budgets,
  setBudgets,
  mode,
  setMode,
  onUpdateChatSettings,
  projectConfig,
  targetScope,
  setTargetScope,
  dependencyInstallMode,
  setDependencyInstallMode,
  onSaveProjectConfig,
  busy,
}) {
  const disabled = !diagnostics || busy;
  const isRunning = run?.status === 'running';
  const canSaveProject = projectConfig.sourceType === 'template'
    || Boolean(projectConfig.project && projectConfig.acceptanceScript);

  return (
    <AdvancedPanel>
      <div className="advanced-body">
        <section className="advanced-group">
          <h2>Proyecto, script y área de trabajo</h2>
          <ProjectSelector
            sourceType={projectConfig.sourceType}
            onSourceTypeChange={projectConfig.onSourceTypeChange}
            projectPath={projectConfig.projectPath}
            onProjectPathChange={projectConfig.onProjectPathChange}
            project={projectConfig.project}
            acceptanceScript={projectConfig.acceptanceScript}
            onAcceptanceScriptChange={projectConfig.onAcceptanceScriptChange}
            onInspect={projectConfig.onInspect}
            onCreateProject={projectConfig.onCreateProject}
            areas={projectConfig.areas}
            browse={projectConfig.browse}
            onBrowse={projectConfig.onBrowse}
            onAddArea={projectConfig.onAddArea}
            onRemoveArea={projectConfig.onRemoveArea}
            onSelectFolder={projectConfig.onSelectFolder}
            inspecting={projectConfig.inspecting}
            disabled={disabled || isRunning}
            error={projectConfig.error}
          />

          <div className="advanced-field">
            <label htmlFor="adv-target-scope">Área a trabajar (opcional)</label>
            <input
              id="adv-target-scope"
              type="text"
              value={targetScope}
              onChange={e => setTargetScope(e.target.value)}
              placeholder="Ej. src/App.jsx, README.md o autenticación"
              autoComplete="off"
              disabled={disabled || isRunning}
            />
          </div>

          {projectConfig.sourceType === 'local-project' && (
            <label className="row-inline advanced-checkbox" htmlFor="adv-allow-npm-scripts">
              <input
                id="adv-allow-npm-scripts"
                type="checkbox"
                checked={dependencyInstallMode === 'approved-scripts'}
                onChange={e => setDependencyInstallMode(e.target.checked ? 'approved-scripts' : 'safe')}
                disabled={disabled || isRunning}
              />
              <span>Permitir scripts de instalación de npm en la copia temporal</span>
            </label>
          )}

          <div className="inline-actions">
            <SecondaryButton className="sm" onClick={onSaveProjectConfig} disabled={!canSaveProject || disabled || isRunning}>
              Aplicar configuración de proyecto
            </SecondaryButton>
          </div>
        </section>

        <section className="advanced-group">
          <h2>Agentes y roles</h2>
          <div className="kv-list">
            <div className="kv-row">
              <label htmlFor="adv-chat-provider">Proveedor del chat</label>
              <select
                id="adv-chat-provider"
                value={chatSettings?.chatProvider ?? 'auto'}
                onChange={e => onUpdateChatSettings({ chatProvider: e.target.value })}
                disabled={disabled}
              >
                {ROLE_OPTIONS.map(opt => <option key={opt.value} value={opt.value}>{opt.label}</option>)}
              </select>
            </div>
            <div className="kv-row">
              <label htmlFor="adv-token-level">Uso</label>
              <select
                id="adv-token-level"
                value={chatSettings?.tokenLevel ?? 'low'}
                onChange={e => onUpdateChatSettings({ tokenLevel: e.target.value })}
                disabled={disabled}
              >
                {TOKEN_LEVELS.map(opt => <option key={opt.value} value={opt.value}>{opt.label}</option>)}
              </select>
            </div>
            <div className="kv-row">
              <label htmlFor="adv-modo-ahorro">Modo ahorro: usa el agente más barato para cambios pequeños y envía menos contexto</label>
              <input
                id="adv-modo-ahorro"
                type="checkbox"
                checked={chatSettings?.modoAhorro ?? false}
                onChange={e => onUpdateChatSettings({ modoAhorro: e.target.checked })}
                disabled={disabled}
              />
            </div>
            {[
              { id: 'plan', label: 'Planificación' },
              { id: 'implement', label: 'Implementación' },
              { id: 'review', label: 'Revisión' },
              { id: 'fix', label: 'Corrección' },
            ].map(role => (
              <div className="kv-row" key={role.id}>
                <label htmlFor={`adv-role-${role.id}`}>{role.label}</label>
                <select
                  id={`adv-role-${role.id}`}
                  value={roles[role.id]}
                  onChange={e => onUpdateChatSettings({ roles: { [role.id]: e.target.value } })}
                  disabled={disabled}
                >
                  {ROLE_OPTIONS.map(opt => <option key={opt.value} value={opt.value}>{opt.label}</option>)}
                </select>
              </div>
            ))}
          </div>
          <div className="advanced-team-wrap">
            <ActiveTeamPanel
              diagnostics={diagnostics}
              runUsage={run?.usage}
              events={events}
              activeAgent={activeAgent}
              chatSettings={chatSettings}
              savedProjectConfig={savedProjectConfig}
              isRunning={isRunning}
            />
          </div>
        </section>

        <section className="advanced-group">
          <h2>Presupuestos y uso de tokens</h2>
          <div className="kv-list">
            {[
              { id: 'codex', label: 'Nivel Codex' },
              { id: 'antigravity', label: 'Nivel Antigravity' },
              { id: 'claude', label: 'Nivel Claude' },
            ].map(item => (
              <div className="kv-row" key={item.id}>
                <label htmlFor={`adv-usage-${item.id}`}>{item.label}</label>
                <select
                  id={`adv-usage-${item.id}`}
                  value={chatSettings?.usageLevels?.[item.id] ?? 'bajo'}
                  onChange={e => onUpdateChatSettings({ usageLevels: { [item.id]: e.target.value } })}
                  disabled={disabled}
                >
                  {USAGE_OPTIONS.map(opt => <option key={opt.value} value={opt.value}>{opt.label}</option>)}
                </select>
              </div>
            ))}
            <div className="kv-row">
              <label htmlFor="adv-budget-codex">Límite Codex</label>
              <select
                id="adv-budget-codex"
                value={chatSettings?.providers?.codex?.tokenBudget ?? budgets.codex}
                onChange={e => {
                  const tokenBudget = Number(e.target.value);
                  setBudgets(b => ({ ...b, codex: tokenBudget }));
                  onUpdateChatSettings({ providers: { codex: { tokenBudget } } });
                }}
                disabled={disabled}
              >
                {BUDGET_OPTIONS.map(n => <option key={n} value={n}>{n.toLocaleString()} tokens</option>)}
              </select>
            </div>
            <div className="kv-row">
              <label htmlFor="adv-budget-agy">Límite Antigravity</label>
              <select
                id="adv-budget-agy"
                value={chatSettings?.providers?.antigravity?.tokenBudget ?? budgets.antigravity}
                onChange={e => {
                  const tokenBudget = Number(e.target.value);
                  setBudgets(b => ({ ...b, antigravity: tokenBudget }));
                  onUpdateChatSettings({ providers: { antigravity: { tokenBudget } } });
                }}
                disabled={disabled}
              >
                {BUDGET_OPTIONS.map(n => <option key={n} value={n}>{n.toLocaleString()} tokens</option>)}
              </select>
            </div>
            <div className="kv-row">
              <label htmlFor="adv-run-budget-usd">Tope por ejecución (USD)</label>
              <input
                id="adv-run-budget-usd"
                type="number"
                min="0.01"
                max="100"
                step="0.05"
                placeholder="Sin tope"
                value={chatSettings?.runBudgetUsd ?? ''}
                onChange={e => onUpdateChatSettings({ runBudgetUsd: e.target.value === '' ? null : Number(e.target.value) })}
                disabled={disabled}
              />
            </div>
            <div className="kv-row">
              <label htmlFor="adv-exec-mode">Modo de ejecución</label>
              <select id="adv-exec-mode" value={mode} onChange={e => setMode(e.target.value)} disabled={disabled}>
                <option value="codex">Ejecución local real</option>
                <option value="demo">Modo demostración</option>
              </select>
            </div>
          </div>
        </section>

        <section className="advanced-group">
          <h2>Logs técnicos</h2>
          {events.length === 0 ? (
            <p className="muted">Todavía no hay eventos técnicos en esta sesión.</p>
          ) : (
            <div className="logs">
              {events.map(ev => (
                <div key={ev.seq}>
                  <time>{ev.at.slice(11, 19)}</time> <b>[{ev.type}]</b> {ev.message}
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </AdvancedPanel>
  );
}
