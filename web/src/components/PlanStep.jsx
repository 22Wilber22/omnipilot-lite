import { useEffect, useState } from 'react';
import PlanCard from './PlanCard.jsx';
import OddDelegationCard from './OddDelegationCard.jsx';
import { PrimaryButton, SecondaryButton, StatusMessage, StepCard } from './WorkflowUi.jsx';
import { describePlanStep } from '../utils/workflowCopy.js';
import { getStepDisplayStatus } from '../utils/runStatus.js';

export default function PlanStep({
  planMessage,
  run,
  stepStatuses,
  acceptanceScript,
  busy,
  onApproveAndRun,
  onCancel,
  onNewTask,
}) {
  const [editedPlan, setEditedPlan] = useState(null);
  const activePlan = editedPlan || planMessage?.plan || null;
  const planSteps = Array.isArray(run?.plan) && run.plan.length > 0
    ? run.plan
    : (Array.isArray(activePlan?.steps) ? activePlan.steps : []);

  useEffect(() => {
    setEditedPlan(null);
  }, [planMessage?.id]);

  const isRunning = run?.status === 'running';
  const effectiveScript = run?.source?.acceptanceScript || activePlan?.acceptance || acceptanceScript || 'build';

  function handleApproveClick() {
    onApproveAndRun?.(planMessage?.id || null, editedPlan);
  }

  return (
    <section className="workflow-card" aria-label="Paso 2: Plan">
      <div className="workflow-step-head">
        <span className="workflow-step-kicker">Paso 2 de 3 · Plan</span>
        <h1>{isRunning ? 'Ejecutando el plan' : 'Esto es lo que voy a hacer'}</h1>
      </div>

      {isRunning && (
        <StatusMessage variant="wait" title="Trabajando en una copia segura">
          Tu proyecto original no se toca hasta que decidas descargar los cambios.
        </StatusMessage>
      )}

      <ol className="workflow-steps">
        {planSteps.map((step, index) => {
          const progress = stepStatuses?.[step.id];
          const display = progress ? getStepDisplayStatus(progress) : null;
          const status = display
            ? { label: display.key === 'completed' ? `✓ ${display.label}` : display.label, className: display.badgeClass }
            : null;
          return (
            <StepCard key={step.id || index} number={index + 1} status={status}>
              {describePlanStep(step, effectiveScript)}
            </StepCard>
          );
        })}
      </ol>

      <div className="workflow-actions">
        {!isRunning ? (
          <PrimaryButton onClick={handleApproveClick} disabled={busy}>
            {busy ? 'Iniciando...' : 'Aprobar y ejecutar'}
          </PrimaryButton>
        ) : (
          <SecondaryButton className="danger-outline" onClick={onCancel} disabled={busy}>
            Cancelar ejecución
          </SecondaryButton>
        )}
        {!isRunning && (
          <SecondaryButton onClick={onNewTask} disabled={busy}>
            Empezar de nuevo
          </SecondaryButton>
        )}
      </div>

      <details className="workflow-details">
        <summary>Ver detalles</summary>
        <div className="workflow-details-body">
          {activePlan && (
            <PlanCard
              plan={activePlan}
              stepStatuses={run ? stepStatuses : undefined}
              canApprove={false}
              canEdit={!run}
              canCancel={false}
              busy={busy}
              onApprove={nextPlan => setEditedPlan(nextPlan)}
              onChange={nextPlan => setEditedPlan(nextPlan)}
            />
          )}
          {!activePlan && run?.plan && (
            <ol className="plan-compact">
              {run.plan.map((step, index) => (
                <li key={step.id}>
                  <span className="mono-step">{index + 1}</span>
                  <span>{step.title}{step.model ? ` (${step.model})` : ''}</span>
                </li>
              ))}
            </ol>
          )}
          {run?.memory?.delegation && (
            <OddDelegationCard delegation={run.memory.delegation} isTerminal={false} />
          )}
        </div>
      </details>
    </section>
  );
}
