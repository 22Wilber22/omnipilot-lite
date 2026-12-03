import { useEffect, useRef, useState } from 'react';
import {
  IconCheck, IconDownload, IconFile, IconLogo, IconPlay, IconStop,
} from './Icons.jsx';
import { ChatMessage, StatusBadge } from './UiPrimitives.jsx';
import { ProjectSelect } from './WorkflowUi.jsx';
import TooltipInfo from './TooltipInfo.jsx';
import ChatComposer from './ChatComposer.jsx';
import OddDelegationCard from './OddDelegationCard.jsx';
import PlanCard from './PlanCard.jsx';
import QueuedMessages from './QueuedMessages.jsx';
import {
  buildActivityMessages,
  formatProviderTokens,
  formatTokenLevel,
  getAcceptanceLabel,
  getLatestSseUsage,
  getRunStatusLabel,
  getStepDisplayStatus,
} from '../utils/runStatus.js';

function formatDuration(startedAt, completedAt) {
  if (!startedAt || !completedAt) return '—';
  const ms = Math.max(0, new Date(completedAt).getTime() - new Date(startedAt).getTime());
  return ms >= 1000 ? `${(ms / 1000).toFixed(1)} s` : `${ms} ms`;
}

function buildStepProgressMap(events) {
  const map = {};
  for (const ev of events) {
    const stepId = ev.step;
    if (!stepId) continue;
    if (ev.type === 'step.started') {
      map[stepId] = { ...(map[stepId] || {}), status: 'running', message: ev.message, time: ev.at.slice(11, 19) };
    } else if (ev.type === 'step.completed') {
      map[stepId] = { ...(map[stepId] || {}), status: 'completed', message: ev.message, time: ev.at.slice(11, 19) };
    } else if (ev.type === 'step.failed') {
      map[stepId] = { ...(map[stepId] || {}), status: 'failed', error: ev.message, reason: ev.reason || null, time: ev.at.slice(11, 19) };
    } else if (ev.type === 'files.changed' && Array.isArray(ev.files)) {
      map[stepId] = { ...(map[stepId] || {}), files: ev.files };
    }
  }
  return map;
}

// Nombre visible de la IA que respondió el mensaje (campo provider del servidor).
const PROVIDER_LABEL = { claude: 'Claude', antigravity: 'Antigravity', codex: 'Codex', local: 'OmniPilot' };

export default function ChatWorkspace({
  connected, diagnostics, mode, chatSettings,
  composerText, setComposerText,
  messages, pendingAction, run, events, skills,
  onSendMessage, queue = [], onEditQueued, onCancelQueued, onQueueEditingChange, onConvertToTask, onResolvePendingAction, onRetryMessage, onApprove, onCancel, onNewTask, onDownloadEvidence, onDownloadPatch, onOpenSettings,
  onLoadPatch, projectConfig, projects, selectedProjectId, onProjectChange, onFocusProject,
  sending, busy, error,
}) {
  const endRef = useRef(null);
  const [dismissedRetries, setDismissedRetries] = useState(() => new Set());
  const [patchOpen, setPatchOpen] = useState(false);
  const [patchText, setPatchText] = useState('');
  const [loadingPatch, setLoadingPatch] = useState(false);
  const [patchError, setPatchError] = useState('');
  const agyAvailable = Boolean(diagnostics?.antigravity?.available);
  const isPending = run?.status === 'pending';
  const isRunning = run?.status === 'running';
  const isTerminal = run && ['completed', 'failed', 'cancelled', 'baseline_failed', 'acceptance_manifest_changed'].includes(run.status);

  useEffect(() => {
    const reduced = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    endRef.current?.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'end' });
  }, [messages.length, events.length, run?.status]);

  useEffect(() => {
    setPatchOpen(false);
    setPatchText('');
    setPatchError('');
  }, [run?.id]);

  const activity = buildActivityMessages(events);
  const stepStatuses = buildStepProgressMap(events);
  const latestPlanMessageId = [...messages].reverse().find(m => m.plan)?.id ?? null;
  // Cada ejecución pertenece al plan que la originó; un plan nuevo no hereda el estado de una ejecución anterior.
  const runOwnerId = run ? (run.sourceMessageId ?? latestPlanMessageId) : null;
  const planIsActive = isPending || isRunning;
  // Un plan ya convertido en tarea tiene un mensaje posterior con runId; no debe volver a ofrecer acciones tras recargar.
  const convertedPlanIds = new Set();
  let laterRun = false;
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const item = messages[i];
    if (item.plan && laterRun) convertedPlanIds.add(item.id);
    if (item.runId) laterRun = true;
  }
  const modifiedFiles = [...new Set([
    ...events.filter(e => e.type === 'files.changed').flatMap(e => e.files ?? []),
    ...(run?.memory?.steps ?? []).flatMap(s => s.files ?? []),
  ])];
  const agentsUsed = [...new Set((run?.memory?.steps ?? []).map(s => s.agent))];
  const retries = (run?.memory?.steps ?? []).filter(s => s.agent === 'codex-fix').length;
  const activeSkills = skills.filter(s => s.status === 'active').map(s => s.name);
  const appliedSkillNames = (run?.memory?.skills ?? []).map(id => skills.find(skill => skill.id === id)?.name ?? id);
  const isLocalProject = run?.source?.type === 'local-project';
  const sourceName = isLocalProject
    ? (projectConfig.project?.projectPath === run.source.projectPath ? projectConfig.project.name : run.source.projectPath)
    : 'Plantilla de demostración';
  const acceptanceLabel = getAcceptanceLabel(run);
  const resultLabel = getRunStatusLabel(run, events);
  const effectiveUsage = (isRunning ? getLatestSseUsage(events) : null) || run?.usage;
  const codexTokensText = formatProviderTokens(effectiveUsage?.codex, { isRunning });
  const agyTokensText = formatProviderTokens(effectiveUsage?.antigravity, { isRunning });
  const claudeTokensText = formatProviderTokens(effectiveUsage?.claude, { isRunning });
  const tokenLevelName = formatTokenLevel(chatSettings?.tokenLevel);

  const evidencePayload = run ? {
    objetivo: run.goal,
    modo: run.mode === 'codex' ? 'Ejecución local real' : 'Modo demostración',
    oddActivo: true,
    skillsActivas: run.memory?.skills ?? activeSkills,
    delegacion: run.memory?.delegation ?? [],
    agentesUsados: agentsUsed,
    fuente: sourceName,
    archivosModificados: modifiedFiles,
    pruebaDeAceptacion: acceptanceLabel,
    duracion: formatDuration(run.startedAt, run.completedAt),
    reintentos: retries,
    estadoFinal: resultLabel,
  } : null;

  async function handleTogglePatch() {
    if (patchOpen) {
      setPatchOpen(false);
      return;
    }
    if (patchText) {
      setPatchOpen(true);
      return;
    }
    try {
      setLoadingPatch(true);
      setPatchError('');
      setPatchText(await onLoadPatch?.(run.id) || 'No hay diferencias de texto disponibles.');
      setPatchOpen(true);
    } catch (e) {
      setPatchError(e.message || 'No se pudieron cargar los cambios.');
    } finally {
      setLoadingPatch(false);
    }
  }

  return (
    <section className="chat-main" aria-label="Chat de trabajo">
      {!connected && (
        <div className="connect-banner">
          <span>Conecta el token local del servidor en Ajustes para conversar y aprobar planes.</span>
          <button type="button" className="primary sm" onClick={onOpenSettings}>Abrir Ajustes</button>
        </div>
      )}

      <div className="thread">
        {messages.length === 0 && (
          <ChatMessage
            role="assistant"
            author="OmniPilot"
            meta={(
              <span className="row-inline">
                <span className={mode === 'codex' ? 'mode-pill real' : 'mode-pill demo'}>
                  {mode === 'codex' ? 'Ejecución local real' : 'Modo demostración'}
                </span>
                <button type="button" className="secondary sm" onClick={onFocusProject}>
                  Elegir proyecto
                </button>
              </span>
            )}
          >
            <p>Pregúntame lo que necesites o pídeme un plan conceptual. No crearé runs ni modificaré archivos hasta que decidas convertir una idea en tarea y aprobarla.</p>
          </ChatMessage>
        )}

        {projectConfig.savedConfig && (
          <div className="project-chip-bar">
            <button type="button" className="project-chip-btn" onClick={onFocusProject}>
              <IconFile /> Proyecto: {projectConfig.savedConfig.projectName} · {projectConfig.savedConfig.acceptanceScript === 'sin-prueba-de-aceptacion' ? 'sin prueba de aceptación' : `prueba: ${projectConfig.savedConfig.acceptanceScript}`}
              {projectConfig.savedConfig.targetScope ? ` · foco: ${projectConfig.savedConfig.targetScope}` : ''}
            </button>
          </div>
        )}

        {messages.map(m => (
          <div key={m.id} className={m.role === 'user' ? 'bubble-row user' : 'bubble-row assistant'}>
            {m.role !== 'user' && <span className="bubble-avatar"><IconLogo size={16} /></span>}
            <div className={m.role === 'user' ? 'bubble user' : 'bubble assistant'}>
              {m.role !== 'user' && m.provider && <span className="bubble-provider">{PROVIDER_LABEL[m.provider] ?? m.provider}</span>}
              <p>{m.text}</p>
              {m.plan && (
                <PlanCard
                  plan={m.plan}
                  stepStatuses={run && m.id === runOwnerId ? stepStatuses : undefined}
                  canApprove={!planIsActive && m.id === latestPlanMessageId && m.id !== runOwnerId && !convertedPlanIds.has(m.id)}
                  canEdit={!planIsActive && m.id === latestPlanMessageId && m.id !== runOwnerId && !convertedPlanIds.has(m.id)}
                  canCancel={(isRunning && m.id === runOwnerId) || (!planIsActive && m.id === latestPlanMessageId && m.id !== runOwnerId && !convertedPlanIds.has(m.id))}
                  busy={busy}
                  onApprove={editedPlan => onConvertToTask?.(m.id, editedPlan)}
                  onCancel={isRunning ? onCancel : undefined}
                />
              )}
              {(m.type === 'needs-project' || m.actions?.includes('select-project')) && (
                <div className="inline-actions">
                  <button type="button" className="primary sm" onClick={onFocusProject} disabled={busy}>
                    Seleccionar proyecto
                  </button>
                </div>
              )}
              {(m.type === 'plan-conceptual' || m.actions?.includes('convert-to-task')) && !m.plan && !run && (
                <div className="inline-actions">
                  <button type="button" className="primary sm" onClick={() => onConvertToTask(m.id)} disabled={busy}>
                    Convertir en tarea
                  </button>
                </div>
              )}
              {!m.plan && m.actions?.includes('prepare-plan') && pendingAction?.sourceMessageId !== m.id && (
                <div className="inline-actions">
                  <button type="button" className="primary sm" onClick={() => onResolvePendingAction?.('prepare-plan')} disabled={sending || busy}>
                    Preparar plan
                  </button>
                </div>
              )}
              {!m.plan && pendingAction?.sourceMessageId === m.id && (
                <div className="inline-actions">
                  <button type="button" className="primary sm" onClick={() => onResolvePendingAction?.('prepare-plan')} disabled={sending || busy}>
                    Preparar plan
                  </button>
                  <button type="button" className="secondary sm" onClick={() => onResolvePendingAction?.('choose-project')} disabled={sending || busy}>
                    Trabajar en código
                  </button>
                </div>
              )}
              {m.type === 'chat-error' && m.retryable && !m.retried && !dismissedRetries.has(m.id) && (
                <div className="inline-actions">
                  <button type="button" className="primary sm" onClick={() => onRetryMessage?.(m.id)} disabled={sending || busy}>
                    Reintentar
                  </button>
                  <button
                    type="button"
                    className="secondary sm"
                    onClick={() => setDismissedRetries(prev => new Set(prev).add(m.id))}
                    disabled={sending}
                  >
                    Seguir conversando
                  </button>
                </div>
              )}
              <time className="bubble-time">{m.createdAt.slice(11, 19)}</time>
            </div>
          </div>
        ))}

        {sending && (
          <div className="activity-row">
            <span className="activity-actor">Orquestador</span>
            <span className="activity-text">Orquestador pensando…</span>
          </div>
        )}

        {run && (
          <ChatMessage
            role="assistant"
            author="Plan determinista"
            meta={(
              <span className="row-inline">
                <StatusBadge variant={run.status === 'completed' ? 'ok' : (isPending || isRunning || run.status === 'cancelled' ? 'wait' : 'fail')}>
                  {resultLabel}
                </StatusBadge>
                <StatusBadge variant={run.mode === 'codex' ? 'ok' : 'wait'}>
                  {run.mode === 'codex' ? 'Ejecución local real' : 'Modo demostración'}
                </StatusBadge>
                <TooltipInfo text="Plan determinista local. Requiere tu aprobación antes de ejecutar agentes." label="Sobre el plan" />
              </span>
            )}
          >
            <p className="muted-p">
              <strong>Codex</strong> implementa,{' '}
              <strong>{agyAvailable && run.mode === 'codex' ? 'Antigravity' : 'Codex (lectura)'}</strong> revisa y{' '}
              <strong>pruebas locales</strong> verifican.
            </p>
            <div className="run-source-summary">
              <span><strong>Fuente</strong> {sourceName}</span>
              <span>
                <strong>Prueba</strong> <code>{acceptanceLabel}</code>{' '}
                <span className="badge ok" title="La IA no puede cambiar la prueba de aceptación durante la tarea.">Prueba bloqueada</span>
              </span>
              <small>OmniPilot trabaja sobre una copia temporal. Tu proyecto original no se modifica.</small>
            </div>
            <ol className="plan-compact">
              {run.plan.map((s, i) => {
                const st = getStepDisplayStatus(stepStatuses[s.id]);
                return (
                  <li key={s.id}>
                    <span className="mono-step">{i + 1}</span>
                    <span>
                      {s.title}
                      {s.model ? <span className="muted"> ({s.model})</span> : null}
                    </span>
                    <span className={`badge ${st.badgeClass}`}>
                      {st.key === 'completed' ? '✓ ' : ''}{st.label}
                    </span>
                  </li>
                );
              })}
            </ol>
            <OddDelegationCard delegation={run.memory?.delegation} isTerminal={isTerminal} />
            <div className="inline-actions">
              {isPending && (
                <button type="button" className="primary" onClick={onApprove} disabled={busy}>
                  <IconPlay /> {busy ? 'Iniciando...' : 'Aprobar y ejecutar'}
                </button>
              )}
              {isRunning && (
                <button type="button" className="danger" onClick={onCancel} disabled={busy}>
                  <IconStop /> Cancelar ejecución
                </button>
              )}
              {isTerminal && (
                <button type="button" className="secondary" onClick={onNewTask}>
                  Nueva conversación
                </button>
              )}
            </div>
          </ChatMessage>
        )}

        {activity.map(item => (
          <div key={item.id} className={`activity-row ${item.kind}`}>
            <span className="activity-actor">{item.actor}</span>
            <span className="activity-text">{item.text}</span>
            <time className="mono-time">{item.time}</time>
          </div>
        ))}

        {isTerminal && (
          <div className={`result-card ${run.status}`}>
            <div className="between">
              <strong className="result-title">
                {run.status === 'completed' && <IconCheck />} {run.status === 'completed' ? 'Listo' : 'No se pudo'}
              </strong>
              <span className="mono-tag">{formatDuration(run.startedAt, run.completedAt)} · {retries} reintentos</span>
            </div>
            <p className="muted">{resultLabel}</p>

            {modifiedFiles.length > 0 && (
              <div>
                <p className="workflow-section-label">Archivos cambiados</p>
                <div className="files-row">
                  {modifiedFiles.map(f => (
                    <span key={f} className="file-chip"><IconFile /> {f}</span>
                  ))}
                </div>
              </div>
            )}

            <div className="delivery-actions">
              <button type="button" className="secondary sm" onClick={handleTogglePatch} disabled={!run?.id || modifiedFiles.length === 0 || loadingPatch}>
                {loadingPatch ? 'Cargando...' : (patchOpen ? 'Ocultar cambios' : 'Ver cambios')}
              </button>
              <button
                type="button"
                className="secondary sm"
                onClick={() => (modifiedFiles.length > 0 ? onDownloadPatch?.(run.id) : onDownloadEvidence?.(run.id))}
                disabled={!run.id}
              >
                <IconDownload /> Descargar
              </button>
            </div>

            {patchError && <p className="error" role="alert">{patchError}</p>}
            {patchOpen && <pre className="logs workflow-diff">{patchText}</pre>}

            {(run.memory?.verificationOutput || [...events].reverse().find(e => e.type === 'verification.completed' && e.output)?.output) && (
              <details className="fold-block">
                <summary>Detalle de prueba fallida</summary>
                <pre className="logs">{run.memory?.verificationOutput || [...events].reverse().find(e => e.type === 'verification.completed' && e.output)?.output}</pre>
              </details>
            )}

            <details className="fold-block">
              <summary>Ver detalles</summary>
              <dl className="evidence-dl">
                <div><dt>Orquestación</dt><dd><strong>ODD activo</strong></dd></div>
                <div><dt>Objetivo</dt><dd>{evidencePayload.objetivo}</dd></div>
                <div><dt>Skills aplicadas</dt><dd>{appliedSkillNames.join(', ') || activeSkills.join(', ') || 'ODD · Orchestrator-Driven Development'}</dd></div>
                <div><dt>Agentes usados</dt><dd>{agentsUsed.join(', ') || '—'}</dd></div>
                <div><dt>Fuente</dt><dd>{evidencePayload.fuente}</dd></div>
                <div><dt>Archivos modificados</dt><dd className="mono-inline">{modifiedFiles.join(', ') || 'Ninguno'}</dd></div>
                <div><dt>Prueba de aceptación</dt><dd className="mono-inline">{evidencePayload.pruebaDeAceptacion}</dd></div>
                <div><dt>Duración</dt><dd className="mono-inline">{evidencePayload.duracion}</dd></div>
                <div>
                  <dt>Uso por agente (Codex / Antigravity / Claude)</dt>
                  <dd className="mono-inline">
                    Codex — Tokens usados: {codexTokensText}
                    {effectiveUsage?.codex?.budget ? ` / Límite: ${effectiveUsage.codex.budget.toLocaleString()}` : ''}
                    {' · '}
                    Antigravity — Tokens usados: {agyTokensText}
                    {effectiveUsage?.antigravity?.budget ? ` / Límite: ${effectiveUsage.antigravity.budget.toLocaleString()}` : ''}
                    {' · '}
                    Claude — Tokens usados: {claudeTokensText}
                    {effectiveUsage?.claude?.budget ? ` / Límite: ${effectiveUsage.claude.budget.toLocaleString()}` : ''}
                    {` · Uso: ${tokenLevelName}`}
                  </dd>
                </div>
                <div><dt>Estado final</dt><dd>{resultLabel}</dd></div>
              </dl>
              <p className="copy-note">OmniPilot trabajó sobre una copia temporal. El proyecto original no se modificó.</p>
              <div className="delivery-actions">
                <button
                  type="button"
                  className="secondary sm"
                  onClick={() => onDownloadEvidence?.(run.id)}
                  disabled={!run?.id}
                >
                  <IconDownload /> Ficha de evidencia
                </button>
                <button
                  type="button"
                  className="secondary sm"
                  onClick={() => onDownloadPatch?.(run.id)}
                  disabled={!run?.id || modifiedFiles.length === 0}
                  title={modifiedFiles.length > 0 ? 'Descargar parche Git (.diff)' : 'No hay archivos modificados en esta ejecución'}
                >
                  <IconDownload /> Parche (.diff)
                </button>
              </div>
              <p className="muted">Los archivos nunca se descargan automáticamente.</p>
            </details>
          </div>
        )}

        {events.length > 0 && (
          <details className="fold-block">
            <summary>Logs técnicos ({events.length} eventos SSE)</summary>
            <div className="logs">
              {events.map(e => (
                <div key={e.seq}>
                  <time>{e.at.slice(11, 19)}</time> <b>[{e.type}]</b> {e.message}
                </div>
              ))}
            </div>
          </details>
        )}

        <div ref={endRef} />
      </div>

      {error && <p className="error" role="alert">{error}</p>}

      <div className="chat-project-select">
        <ProjectSelect
          projects={projects}
          value={selectedProjectId}
          onChange={onProjectChange}
          disabled={!connected || isRunning || sending}
        />
        {projectConfig.savedConfig?.dependencyInstallMode === 'approved-scripts' && (
          <span className="badge warn">Instalación npm: scripts aprobados</span>
        )}
      </div>

      {queue.length > 0 && (
        <QueuedMessages items={queue} onEdit={onEditQueued} onCancel={onCancelQueued} onEditingChange={onQueueEditingChange} />
      )}

      <ChatComposer
        value={composerText}
        onChange={setComposerText}
        onSend={onSendMessage}
        disabled={!connected || !projectConfig.ready}
        sending={sending}
        queueing={isRunning || isPending}
      />
    </section>
  );
}
