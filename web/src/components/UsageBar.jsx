import { formatProviderTokens, formatTokenLevel } from '../utils/runStatus.js';

const LEVEL_META = {
  unavailable: { label: 'Sin reporte del proveedor', cls: 'empty' },
  idle: { label: 'Sin consumo registrado', cls: 'empty' },
  low: { label: 'Consumo bajo', cls: 'ok' },
  medium: { label: 'Consumo medio', cls: 'warn' },
  high: { label: 'Consumo alto', cls: 'danger' },
  limit: { label: 'Tope alcanzado · proveedor pausado', cls: 'danger' },
};

export default function UsageBar({
  usage,
  label = 'Consumo local',
  tokenLevel = 'low',
  isRunning = false,
}) {
  const level = usage?.level ?? 'idle';
  const pct = usage?.pct ?? 0;
  const filled = level === 'unavailable' || level === 'idle' ? 0 : Math.max(1, Math.round(pct / 10));
  const meta = LEVEL_META[level] || LEVEL_META.idle;
  const tokensDisplay = formatProviderTokens(usage, { isRunning });
  const hasBudget = typeof usage?.budget === 'number' && usage.budget > 0;
  const exceeded = Boolean(usage?.limitReached || (usage?.reported && typeof usage?.tokens === 'number' && hasBudget && usage.tokens > usage.budget));
  const levelName = formatTokenLevel(tokenLevel);

  const tipText = hasBudget
    ? `Límite informativo del nivel: ${usage.budget.toLocaleString()} tokens. No representa la cuota restante de tu proveedor.`
    : 'Consumo reportado por el servidor para esta ejecución.';

  return (
    <div className="usage-wrap tip-wrap" tabIndex={0} aria-label={`${label}: Tokens usados ${tokensDisplay}`}>
      <div className="usage-head">
        <span className="usage-label">
          Tokens usados: <strong>{tokensDisplay}</strong>
        </span>
        {exceeded && <span className="badge fail">Excedido</span>}
      </div>
      <div className="usage-head">
        <span className="muted">
          Detalle de planes: {levelName}
          {hasBudget ? ` · Límite: ${usage.budget.toLocaleString()} (informativo)` : ''}
        </span>
      </div>
      <div className="usage-segments" aria-hidden="true">
        {Array.from({ length: 10 }, (_, i) => (
          <span key={i} className={i < filled ? `seg ${meta.cls}` : 'seg'} />
        ))}
      </div>
      <span className="tip-box" role="tooltip">{tipText}</span>
    </div>
  );
}
