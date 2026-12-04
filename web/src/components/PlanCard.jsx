import { useEffect, useState } from 'react';
import { getStepDisplayStatus } from '../utils/runStatus.js';

const AGENT_LABEL = {
  antigravity: 'Antigravity',
  codex: 'Codex',
  'codex-2': 'Codex (cuenta 2)',
  claude: 'Claude',
  'local-verifier': 'Verificador local',
};

const ROLE_LABEL = {
  plan: 'Planificar',
  review: 'Revisar',
  implement: 'Implementar',
  fix: 'Corregir',
  verify: 'Verificar',
};

function cloneSteps(steps) {
  return steps.map(step => ({ ...step }));
}

function stepsDiffer(originalSteps, draftSteps) {
  if (!Array.isArray(originalSteps) || !Array.isArray(draftSteps) || originalSteps.length !== draftSteps.length) {
    return false;
  }
  return draftSteps.some((step, i) => (
    String(step.task || '').trim() !== String(originalSteps[i]?.task || '').trim()
    || String(step.model || '').trim() !== String(originalSteps[i]?.model || '').trim()
  ));
}

// Progreso por paso: muestra el estado en vivo (stepStatuses) derivado de los eventos SSE de executePlan.
export default function PlanCard({
  plan,
  stepStatuses,
  canEdit = false,
  canApprove = false,
  canCancel = false,
  busy = false,
  onApprove,
  onCancel,
  onChange,
}) {
  const [editing, setEditing] = useState(false);
  const [draftSteps, setDraftSteps] = useState(() => (Array.isArray(plan?.steps) ? cloneSteps(plan.steps) : []));
  const [hidden, setHidden] = useState(false);

  useEffect(() => {
    if (Array.isArray(plan?.steps)) {
      setDraftSteps(cloneSteps(plan.steps));
    }
  }, [plan]);

  if (!plan || !Array.isArray(plan.steps)) return null;

  const activeSteps = editing ? draftSteps : draftSteps;

  function updateStep(index, field, value) {
    setDraftSteps(prev => prev.map((step, i) => (
      i === index ? { ...step, [field]: value } : step
    )));
  }

  function buildEditedPlan() {
    return {
      ...plan,
      steps: draftSteps.map(step => ({
        ...step,
        task: String(step.task || '').trim(),
        model: step.model && String(step.model).trim() ? String(step.model).trim() : null,
      })),
    };
  }

  function handleApproveClick() {
    setEditing(false);
    onApprove?.(buildEditedPlan());
  }

  function handleCancelClick() {
    if (editing) {
      setDraftSteps(cloneSteps(plan.steps));
      setEditing(false);
      return;
    }
    if (onCancel) {
      onCancel();
      return;
    }
    setHidden(true);
  }

  if (hidden) {
    return (
      <div className="plan-card" aria-label="Plan oculto">
        <p className="muted">Plan oculto temporalmente en esta vista (sigue guardado en la conversación y volverá a mostrarse al recargar).</p>
        <div className="inline-actions">
          <button type="button" className="secondary sm" onClick={() => setHidden(false)}>
            Mostrar plan oculto
          </button>
        </div>
      </div>
    );
  }

  const hasLocalEdits = stepsDiffer(plan.steps, draftSteps);

  return (
    <div className="plan-card" aria-label="Plan de trabajo">
      <p className="plan-card-goal"><strong>Plan:</strong> {plan.goal}</p>
      <ol className="plan-card-steps">
        {activeSteps.map((step, index) => {
          const progress = stepStatuses?.[step.id];
          const displayStatus = progress ? getStepDisplayStatus(progress) : null;
          return (
            <li key={step.id}>
              <span className="plan-card-role">{ROLE_LABEL[step.role] || step.role}</span>
              {' · '}
              <span>{AGENT_LABEL[step.agent] || step.agent}</span>
              {!editing && (
                step.model
                  ? <span className="muted"> ({step.model})</span>
                  : <span className="muted"> (modelo predeterminado)</span>
              )}
              {displayStatus && (
                <>
                  {' '}
                  <span className={`badge ${displayStatus.badgeClass}`}>
                    {displayStatus.key === 'completed' ? '✓ ' : ''}{displayStatus.label}
                  </span>
                </>
              )}

              {editing ? (
                <div className="plan-card-edit-fields">
                  <label className="muted">
                    Tarea ({step.id}):
                    <input
                      type="text"
                      value={step.task || ''}
                      maxLength={600}
                      onChange={e => updateStep(index, 'task', e.target.value)}
                      disabled={busy}
                    />
                  </label>
                  {step.agent !== 'local-verifier' && (
                    <label className="muted">
                      Modelo:
                      <input
                        type="text"
                        value={step.model ?? ''}
                        maxLength={120}
                        placeholder="predeterminado"
                        onChange={e => updateStep(index, 'model', e.target.value)}
                        disabled={busy}
                      />
                    </label>
                  )}
                </div>
              ) : (
                <div className="muted">{step.task}</div>
              )}

              {step.depends_on?.length > 0 && (
                <div className="muted">Espera a: {step.depends_on.join(', ')}</div>
              )}
              {progress?.files?.length > 0 && (
                <div className="muted">Archivos: {progress.files.join(', ')}</div>
              )}
              {progress?.error && (
                <div className="error">{progress.error}</div>
              )}
            </li>
          );
        })}
      </ol>
      <p className="muted">
        {editing || hasLocalEdits
          ? 'Edición temporal en esta vista: se perderá al recargar hasta que pulses Convertir en tarea (el servidor validará el plan).'
          : 'Los modelos son una propuesta del orquestador; se aplicarán al ejecutar.'}
      </p>
      {plan.acceptance === 'sin-prueba-de-aceptacion' && <p className="muted">Sin prueba de aceptación: los cambios no se verificarán.</p>}
      {plan.acceptance && plan.acceptance !== 'sin-prueba-de-aceptacion' && <p className="muted">Prueba de aceptación: <code>npm run {plan.acceptance}</code></p>}
      {Array.isArray(plan.risks) && plan.risks.length > 0 && (
        <p className="muted">Riesgos: {plan.risks.join('; ')}</p>
      )}

      {(canApprove || canEdit || canCancel) && (
        <div className="inline-actions">
          {canApprove && (
            <button
              type="button"
              className="primary sm"
              onClick={handleApproveClick}
              disabled={busy}
            >
              {busy ? 'Creando tarea...' : 'Convertir en tarea'}
            </button>
          )}
          {canEdit && (
            <button
              type="button"
              className="secondary sm"
              onClick={() => {
                if (editing) onChange?.(buildEditedPlan());
                setEditing(v => !v);
              }}
              disabled={busy}
            >
              {editing ? 'Listo' : 'Editar'}
            </button>
          )}
          {canCancel && (
            <button
              type="button"
              className="secondary sm"
              onClick={handleCancelClick}
              disabled={busy}
            >
              {editing ? 'Descartar cambios' : (onCancel ? 'Cancelar' : 'Ocultar')}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
