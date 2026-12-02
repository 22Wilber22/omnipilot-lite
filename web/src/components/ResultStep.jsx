import { useState } from 'react';
import { IconDownload, IconFile } from './Icons.jsx';
import { PrimaryButton, SecondaryButton, StatusMessage } from './WorkflowUi.jsx';
import { formatRunDuration, summarizeRunOutcome } from '../utils/workflowCopy.js';
import {
  formatProviderTokens,
  formatTokenLevel,
  getAcceptanceLabel,
  getRunStatusLabel,
} from '../utils/runStatus.js';

export default function ResultStep({
  run,
  events,
  skills,
  chatSettings,
  sourceName,
  onNewTask,
  onLoadPatch,
  onDownloadPatch,
  onDownloadEvidence,
}) {
  const [patchOpen, setPatchOpen] = useState(false);
  const [patchText, setPatchText] = useState('');
  const [loadingPatch, setLoadingPatch] = useState(false);
  const [patchError, setPatchError] = useState('');

  if (!run) return null;

  const modifiedFiles = [...new Set([
    ...events.filter(e => e.type === 'files.changed').flatMap(e => e.files ?? []),
    ...(run.memory?.steps ?? []).flatMap(s => s.files ?? []),
  ])];
  const outcome = summarizeRunOutcome(run, events, modifiedFiles);
  const agentsUsed = [...new Set((run.memory?.steps ?? []).map(s => s.agent))];
  const retries = (run.memory?.steps ?? []).filter(s => s.agent === 'codex-fix').length;
  const appliedSkillNames = (run.memory?.skills ?? []).map(id => skills.find(s => s.id === id)?.name ?? id);
  const verificationOutput = run.memory?.verificationOutput
    || [...events].reverse().find(e => e.type === 'verification.completed' && e.output)?.output
    || '';
  const usage = run.usage;
  const codexTokens = formatProviderTokens(usage?.codex);
  const agyTokens = formatProviderTokens(usage?.antigravity);
  const claudeTokens = formatProviderTokens(usage?.claude);
  const usageLevel = formatTokenLevel(chatSettings?.tokenLevel);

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
      const diff = await onLoadPatch?.(run.id);
      setPatchText(diff || 'No hay diferencias de texto disponibles.');
      setPatchOpen(true);
    } catch (e) {
      setPatchError(e.message || 'No se pudieron cargar los cambios.');
    } finally {
      setLoadingPatch(false);
    }
  }

  return (
    <section className="workflow-card" aria-label="Paso 3: Resultado">
      <div className="workflow-step-head">
        <span className="workflow-step-kicker">Paso 3 de 3 · Resultado</span>
        <h1>{outcome.title}</h1>
      </div>

      <StatusMessage variant={outcome.variant} title={outcome.title}>
        {outcome.summary}
      </StatusMessage>

      {modifiedFiles.length > 0 && (
        <div className="workflow-files">
          <p className="workflow-section-label">Archivos cambiados</p>
          <div className="files-row">
            {modifiedFiles.map(file => (
              <span key={file} className="file-chip"><IconFile /> {file}</span>
            ))}
          </div>
        </div>
      )}

      <div className="workflow-actions">
        <SecondaryButton
          onClick={handleTogglePatch}
          disabled={modifiedFiles.length === 0 || loadingPatch}
          title={modifiedFiles.length > 0 ? 'Ver los cambios generados' : 'No hay archivos cambiados'}
        >
          {loadingPatch ? 'Cargando...' : (patchOpen ? 'Ocultar cambios' : 'Ver cambios')}
        </SecondaryButton>

        <SecondaryButton
          onClick={() => (modifiedFiles.length > 0 ? onDownloadPatch?.(run.id) : onDownloadEvidence?.(run.id))}
          disabled={!run.id}
        >
          <IconDownload /> Descargar
        </SecondaryButton>

        <PrimaryButton onClick={onNewTask}>
          Nueva tarea
        </PrimaryButton>
      </div>

      {patchError && <p className="error" role="alert">{patchError}</p>}

      {patchOpen && (
        <pre className="logs workflow-diff">{patchText}</pre>
      )}

      <details className="workflow-details">
        <summary>Ver detalles</summary>
        <div className="workflow-details-body">
          {verificationOutput && (
            <details className="fold-block">
              <summary>Salida de la comprobación</summary>
              <pre className="logs">{verificationOutput}</pre>
            </details>
          )}

          <div className="fold-block">
            <strong className="workflow-section-label">Ficha de evidencia</strong>
            <dl className="evidence-dl">
              <div><dt>Objetivo</dt><dd>{run.goal}</dd></div>
              <div><dt>Proyecto</dt><dd>{sourceName}</dd></div>
              <div><dt>Comprobación</dt><dd className="mono-inline">{getAcceptanceLabel(run)}</dd></div>
              <div><dt>Archivos cambiados</dt><dd className="mono-inline">{modifiedFiles.join(', ') || 'Ninguno'}</dd></div>
              <div><dt>Agentes usados</dt><dd>{agentsUsed.join(', ') || '—'}</dd></div>
              <div><dt>Reglas aplicadas</dt><dd>{appliedSkillNames.join(', ') || '—'}</dd></div>
              <div><dt>Duración</dt><dd className="mono-inline">{formatRunDuration(run.startedAt, run.completedAt)} · {retries} reintentos</dd></div>
              <div>
                <dt>Uso por agente</dt>
                <dd className="mono-inline">
                  Codex: {codexTokens}
                  {usage?.codex?.budget ? ` / Límite: ${usage.codex.budget.toLocaleString()}` : ''}
                  {' · '}
                  Antigravity: {agyTokens}
                  {usage?.antigravity?.budget ? ` / Límite: ${usage.antigravity.budget.toLocaleString()}` : ''}
                  {' · '}
                  Claude: {claudeTokens}
                  {usage?.claude?.budget ? ` / Límite: ${usage.claude.budget.toLocaleString()}` : ''}
                  {` · Uso: ${usageLevel}`}
                </dd>
              </div>
              <div><dt>Estado final</dt><dd>{getRunStatusLabel(run, events)}</dd></div>
            </dl>
            <p className="copy-note">OmniPilot trabajó sobre una copia temporal. Tu proyecto original no se modificó.</p>
            <div className="delivery-actions">
              <SecondaryButton className="sm" onClick={() => onDownloadEvidence?.(run.id)} disabled={!run.id}>
                <IconDownload /> Ficha de evidencia
              </SecondaryButton>
              <SecondaryButton
                className="sm"
                onClick={() => onDownloadPatch?.(run.id)}
                disabled={!run.id || modifiedFiles.length === 0}
              >
                <IconDownload /> Parche (.diff)
              </SecondaryButton>
            </div>
          </div>

          {events.length > 0 && (
            <details className="fold-block">
              <summary>Logs técnicos ({events.length} eventos)</summary>
              <div className="logs">
                {events.map(ev => (
                  <div key={ev.seq}>
                    <time>{ev.at.slice(11, 19)}</time> <b>[{ev.type}]</b> {ev.message}
                  </div>
                ))}
              </div>
            </details>
          )}
        </div>
      </details>
    </section>
  );
}
