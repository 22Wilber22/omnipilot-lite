import { PrimaryButton, ProjectSelect, SecondaryButton, StatusMessage } from './WorkflowUi.jsx';

export default function StartStep({
  connected,
  promptText,
  onPromptChange,
  projects,
  selectedProjectId,
  onProjectChange,
  onStart,
  sending,
  busy,
  messages,
  pendingAction,
  onResolvePendingAction,
  onRetryMessage,
  onOpenSettings,
  inspectingProject,
}) {
  const latestAssistant = [...messages].reverse().find(m => m.role !== 'user' && !m.plan);
  const canSubmit = connected && !sending && !busy && !inspectingProject && Boolean(promptText.trim());

  function handleSubmit(event) {
    event.preventDefault();
    if (!canSubmit) return;
    onStart(promptText.trim());
  }

  return (
    <section className="workflow-card" aria-label="Paso 1: Inicio">
      <div className="workflow-step-head">
        <span className="workflow-step-kicker">Paso 1 de 3 · Inicio</span>
        <h1>¿Qué quieres que haga?</h1>
      </div>

      {!connected && (
        <StatusMessage variant="wait" title="Conecta el servidor local">
          Abre Conexión arriba para pegar el token local y empezar a trabajar.
          {' '}
          <SecondaryButton className="sm" onClick={onOpenSettings}>Abrir conexión</SecondaryButton>
        </StatusMessage>
      )}

      <form className="workflow-form" onSubmit={handleSubmit}>
        <label className="sr-only" htmlFor="workflow-prompt">¿Qué quieres que haga?</label>
        <textarea
          id="workflow-prompt"
          className="workflow-textarea"
          rows={5}
          value={promptText}
          onChange={event => onPromptChange(event.target.value)}
          placeholder="Describe en tus palabras qué quieres cambiar o comprobar..."
          disabled={!connected || sending || busy}
        />

        <div className="workflow-start-footer">
          <ProjectSelect
            projects={projects}
            value={selectedProjectId}
            onChange={onProjectChange}
            disabled={!connected || sending || busy || inspectingProject}
          />
          <PrimaryButton type="submit" disabled={!canSubmit}>
            {sending ? 'Preparando...' : 'Empezar'}
          </PrimaryButton>
        </div>
      </form>

      {inspectingProject && (
        <StatusMessage variant="wait" title="Cargando proyecto">
          Revisando los archivos del proyecto seleccionado...
        </StatusMessage>
      )}

      {sending && (
        <StatusMessage variant="wait" title="Preparando el plan">
          Analizando tu pedido para proponerte los pasos.
        </StatusMessage>
      )}

      {!sending && latestAssistant && (
        <div className="workflow-reply">
          <p>{latestAssistant.text}</p>
          <div className="inline-actions">
            {(latestAssistant.actions?.includes('prepare-plan') || pendingAction?.sourceMessageId === latestAssistant.id) && (
              <PrimaryButton className="sm" onClick={() => onResolvePendingAction?.('prepare-plan')} disabled={sending || busy}>
                Preparar plan
              </PrimaryButton>
            )}
            {latestAssistant.type === 'chat-error' && latestAssistant.retryable && !latestAssistant.retried && (
              <SecondaryButton className="sm" onClick={() => onRetryMessage?.(latestAssistant.id)} disabled={sending || busy}>
                Reintentar
              </SecondaryButton>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
