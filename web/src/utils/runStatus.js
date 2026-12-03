export const TOKEN_LEVEL_LABELS = {
  low: 'Bajo',
  medium: 'Medio',
  high: 'Alto',
};

export function formatTokenLevel(tokenLevel) {
  return TOKEN_LEVEL_LABELS[tokenLevel] || 'Bajo';
}

export function getStepDisplayStatus(stepState) {
  if (!stepState || !stepState.status || stepState.status === 'pending') {
    return { key: 'pending', label: 'Pendiente', badgeClass: '' };
  }
  if (stepState.status === 'running') {
    return { key: 'running', label: 'En curso', badgeClass: 'wait' };
  }
  if (stepState.status === 'completed' || stepState.status === 'ok') {
    return { key: 'completed', label: 'Completado', badgeClass: 'ok' };
  }
  if (stepState.status === 'failed') {
    const errText = `${stepState.reason || ''} ${stepState.error || ''}`;
    if (stepState.reason === 'sin_cambios' || /sin_cambios/i.test(errText)) {
      return { key: 'failed', label: 'Sin cambios', badgeClass: 'err' };
    }
    return { key: 'failed', label: 'Fallido', badgeClass: 'err' };
  }
  return { key: 'pending', label: 'Pendiente', badgeClass: '' };
}

function extractFailureDetail(run, events = []) {
  const lastFailedEvent = [...events].reverse().find(e => e.type === 'step.failed');
  if (lastFailedEvent) {
    if (lastFailedEvent.reason) return lastFailedEvent.reason;
    const exitMatch = String(lastFailedEvent.message || '').match(/exit\s+\d+/i);
    if (exitMatch) return exitMatch[0];
    if (lastFailedEvent.code !== undefined && lastFailedEvent.code !== null) {
      return `Exit ${lastFailedEvent.code}`;
    }
  }
  const lastFailedStep = [...(run?.memory?.steps ?? [])].reverse().find(s => s.status === 'failed');
  if (lastFailedStep?.summary) {
    if (/sin_cambios/i.test(lastFailedStep.summary)) return 'sin_cambios';
    if (/budget_usd_exceeded/i.test(lastFailedStep.summary)) return 'budget_usd_exceeded';
    const exitMatch = String(lastFailedStep.summary).match(/exit\s+\d+/i);
    if (exitMatch) return exitMatch[0];
    return lastFailedStep.summary.slice(0, 80);
  }
  const lastProblem = run?.memory?.problems?.at(-1);
  if (lastProblem) {
    if (/sin_cambios/i.test(lastProblem)) return 'sin_cambios';
    if (/budget_usd_exceeded/i.test(lastProblem)) return 'budget_usd_exceeded';
    const exitMatch = String(lastProblem).match(/exit\s+\d+/i);
    if (exitMatch) return exitMatch[0];
  }
  return null;
}

function isVerifyFailure(run, events = []) {
  if (run?.status === 'baseline_failed') return true;
  const lastFailedEvent = [...events].reverse().find(e => e.type === 'step.failed');
  if (lastFailedEvent) {
    return lastFailedEvent.role === 'verify'
      || lastFailedEvent.step === 'verify'
      || lastFailedEvent.step === 'baseline'
      || lastFailedEvent.agent === 'local-verifier';
  }
  const lastVerifyEv = [...events].reverse().find(e => e.type === 'verification.completed');
  if (lastVerifyEv && lastVerifyEv.passed === false) return true;
  const lastStep = (run?.memory?.steps ?? []).at(-1);
  return Boolean(lastStep && lastStep.status === 'failed' && lastStep.agent === 'local-verifier');
}

export function getRunStatusLabel(run, events = []) {
  if (!run?.status) return '';
  if (run.status === 'pending') return 'Pendiente de aprobación';
  if (run.status === 'running') return 'En ejecución';
  if (run.status === 'completed') return run.source?.acceptanceScript === 'sin-prueba-de-aceptacion' ? 'Completada sin prueba de aceptación' : 'Pruebas aprobadas';
  if (run.status === 'cancelled') return 'Ejecución cancelada';

  const detail = extractFailureDetail(run, events);
  if (isVerifyFailure(run, events)) {
    return detail ? `Prueba fallida (${detail})` : 'Prueba fallida';
  }
  return detail ? `Fallido (${detail})` : 'Fallido';
}

const NO_ACCEPTANCE_SCRIPT = 'sin-prueba-de-aceptacion';

export function getAcceptanceLabel(run) {
  const planAcceptance = run?.executionPlan?.acceptance;
  if (planAcceptance === NO_ACCEPTANCE_SCRIPT) return 'sin prueba de aceptación';
  if (planAcceptance) return `npm run ${planAcceptance}`;
  if (run?.source?.type === 'local-project' && run.source.acceptanceScript === NO_ACCEPTANCE_SCRIPT) {
    return 'sin prueba de aceptación';
  }
  if (run?.source?.type === 'local-project' && run.source.acceptanceScript) {
    return `npm run ${run.source.acceptanceScript}`;
  }
  return run?.memory?.acceptance || '—';
}

export function getLatestSseUsage(events = []) {
  for (let i = events.length - 1; i >= 0; i -= 1) {
    if (events[i]?.usage && typeof events[i].usage === 'object') {
      return events[i].usage;
    }
  }
  return null;
}

export function formatProviderTokens(entry, { isRunning = false } = {}) {
  if (!entry) return isRunning ? 'Midiendo…' : '—';
  if (entry.level === 'unavailable' || entry.tokens === null || entry.tokens === undefined) {
    return isRunning ? 'Midiendo…' : '—';
  }
  if (!entry.reported) {
    return isRunning ? 'Midiendo…' : '—';
  }
  return Number(entry.tokens).toLocaleString();
}

export function resolveActivityActor(agent) {
  const value = String(agent || '').toLowerCase();
  if (value.includes('claude')) return { actor: 'Claude', kind: 'claude' };
  if (value.includes('antigravity')) return { actor: 'Antigravity', kind: 'agy' };
  if (value.includes('codex')) return { actor: 'Codex', kind: 'codex' };
  return { actor: 'Verificador local', kind: 'verify' };
}

export function buildActivityMessages(events = []) {
  const list = [];
  const stepActors = {};
  let lastWriterAgent = '';

  for (const ev of events) {
    if (ev.type === 'step.started' || ev.type === 'step.completed' || ev.type === 'step.failed') {
      if (ev.step && ev.agent) stepActors[ev.step] = ev.agent;
      if (ev.role === 'implement' || ev.role === 'fix') lastWriterAgent = ev.agent || lastWriterAgent;
      const { actor, kind } = resolveActivityActor(ev.agent);
      list.push({
        id: ev.seq,
        actor,
        kind: ev.type === 'step.failed' ? 'fail' : kind,
        text: ev.message,
        time: ev.at.slice(11, 19),
      });
    } else if (ev.type === 'log' && ev.fallback) {
      list.push({ id: ev.seq, actor: 'OmniPilot', kind: 'warn', text: ev.message, time: ev.at.slice(11, 19) });
    } else if (ev.type === 'budget.warning') {
      list.push({ id: ev.seq, actor: 'OmniPilot', kind: 'warn', text: ev.message, time: ev.at.slice(11, 19) });
    } else if (ev.type === 'files.changed') {
      const changeAgent = ev.agent || (ev.step ? stepActors[ev.step] : '') || lastWriterAgent || 'codex';
      const { actor, kind } = resolveActivityActor(changeAgent);
      list.push({ id: ev.seq, actor, kind, text: `Archivos actualizados: ${(ev.files ?? []).join(', ')}`, time: ev.at.slice(11, 19) });
    } else if (ev.type === 'verification.completed') {
      list.push({ id: ev.seq, actor: 'Verificador local', kind: ev.passed ? 'ok' : 'fail', text: ev.message, time: ev.at.slice(11, 19) });
    } else if (ev.type === 'plan' && ev.source) {
      const source = ev.source === 'local-project' ? ev.projectPath : 'Plantilla de demostración';
      const script = ev.acceptanceScript === NO_ACCEPTANCE_SCRIPT ? ' · sin prueba de aceptación' : (ev.acceptanceScript ? ` · npm run ${ev.acceptanceScript}` : '');
      list.push({ id: ev.seq, actor: 'OmniPilot', kind: 'verify', text: `Fuente: ${source}${script}`, time: ev.at.slice(11, 19) });
    }
  }
  return list;
}
