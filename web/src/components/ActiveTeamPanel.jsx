import { IconCheck, IconCode, IconFile, IconShield } from './Icons.jsx';
import { StatusBadge } from './UiPrimitives.jsx';
import UsageBar from './UsageBar.jsx';
import { formatTokenLevel, getLatestSseUsage } from '../utils/runStatus.js';

function agentStatus(available, isBusy, checked) {
  if (isBusy) return { label: 'En uso', variant: 'info' };
  if (!checked) return { label: 'Sin conexión', variant: 'wait' };
  return available ? { label: 'Disponible', variant: 'ok' } : { label: 'Sin conexión', variant: 'fail' };
}

export default function ActiveTeamPanel({
  diagnostics,
  runUsage,
  events = [],
  activeAgent,
  chatSettings,
  savedProjectConfig,
  isRunning,
  onOpenProjectPicker,
}) {
  const checked = Boolean(diagnostics);
  const effectiveUsage = (isRunning ? getLatestSseUsage(events) : null) || runUsage;
  const codexSt = agentStatus(Boolean(diagnostics?.codex?.available), String(activeAgent).includes('codex'), checked);
  const agySt = agentStatus(Boolean(diagnostics?.antigravity?.available), String(activeAgent).includes('antigravity'), checked);
  const claudeAvailable = diagnostics?.claude !== undefined ? Boolean(diagnostics.claude.available) : true;
  const claudeSt = agentStatus(claudeAvailable, String(activeAgent).includes('claude'), checked);
  const verifySt = activeAgent === 'local-verifier'
    ? { label: 'En uso', variant: 'info' }
    : { label: 'Disponible', variant: 'ok' };

  const chatProviderLabel = {
    codex: 'Codex',
    antigravity: 'Antigravity',
    claude: 'Claude',
  }[chatSettings?.chatProvider] || 'Automático';
  const tokenLevelLabel = `Uso: ${formatTokenLevel(chatSettings?.tokenLevel)}`;

  return (
    <div className="team-list">
      <div className="conv-chip">
        Conversación: <strong>{chatProviderLabel}</strong> · {tokenLevelLabel}
      </div>

      {savedProjectConfig && onOpenProjectPicker && (
        <button
          type="button"
          className="project-chip-btn full"
          onClick={onOpenProjectPicker}
          disabled={isRunning}
          title={isRunning ? 'Bloqueado durante ejecución activa' : 'Cambiar proyecto'}
        >
          <IconFile /> Proyecto: {savedProjectConfig.projectName} · {savedProjectConfig.acceptanceScript}
        </button>
      )}

      <article className="team-card">
        <div className="between">
          <strong className="team-name"><IconCode /> Codex</strong>
          <StatusBadge variant={codexSt.variant}>{codexSt.label}</StatusBadge>
        </div>
        <p className="muted">Implementación y corrección</p>
        <UsageBar usage={effectiveUsage?.codex} label="Presupuesto local Codex" tokenLevel={chatSettings?.tokenLevel} isRunning={isRunning} />
        <p className="muted mono-inline">{effectiveUsage?.codex?.usdPer1kTokens > 0 ? `Costo estimado: ${(effectiveUsage?.codex?.costUsd ?? 0).toFixed(4)} USD` : 'Costo: sin tarifa verificada'}</p>
      </article>

      <article className="team-card">
        <div className="between">
          <strong className="team-name"><IconShield /> Antigravity</strong>
          <StatusBadge variant={agySt.variant}>{agySt.label}</StatusBadge>
        </div>
        <p className="muted">Planificación y revisión</p>
        <UsageBar usage={effectiveUsage?.antigravity} label="Presupuesto local Antigravity" tokenLevel={chatSettings?.tokenLevel} isRunning={isRunning} />
        <p className="muted mono-inline">{effectiveUsage?.antigravity?.usdPer1kTokens > 0 ? `Costo estimado: ${(effectiveUsage?.antigravity?.costUsd ?? 0).toFixed(4)} USD` : 'Costo: sin tarifa verificada'}</p>
      </article>

      <article className="team-card">
        <div className="between">
          <strong className="team-name"><IconCode /> Claude</strong>
          <StatusBadge variant={claudeSt.variant}>{claudeSt.label}</StatusBadge>
        </div>
        <p className="muted">Orquestación, revisión e implementación</p>
        <UsageBar usage={effectiveUsage?.claude} label="Presupuesto local Claude" tokenLevel={chatSettings?.tokenLevel} isRunning={isRunning} />
        <p className="muted mono-inline">{effectiveUsage?.claude?.usdPer1kTokens > 0 ? `Costo estimado: ${(effectiveUsage?.claude?.costUsd ?? 0).toFixed(4)} USD` : 'Costo: sin tarifa verificada'}</p>
      </article>

      <article className="team-card">
        <div className="between">
          <strong className="team-name"><IconCheck /> Verificador local</strong>
          <StatusBadge variant={verifySt.variant}>{verifySt.label}</StatusBadge>
        </div>
        <p className="muted">Pruebas de aceptación fijas · 0 tokens</p>
      </article>

      <div className="conv-chip mono-inline">
        Total estimado: <strong>${(effectiveUsage?.costUsd ?? 0).toFixed(4)} USD</strong>
        {effectiveUsage?.costUsdPartial ? ' (parcial)' : ''}
        {effectiveUsage?.budgetUsd ? <> / ${Number(effectiveUsage.budgetUsd).toFixed(2)} tope</> : null}
      </div>

      <p className="muted sidebar-note">El orquestador elige según el rol y disponibilidad.</p>
    </div>
  );
}
