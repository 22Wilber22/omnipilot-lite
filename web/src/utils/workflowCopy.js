const VERIFY_SCRIPT_PHRASES = {
  build: 'comprobar que el proyecto compila',
  test: 'ejecutar las pruebas del proyecto',
  lint: 'revisar el estilo del código',
  typecheck: 'comprobar los tipos del proyecto',
};

function cleanSentenceFragment(text) {
  return String(text || '')
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/[.。]+$/, '');
}

function formatVerifyPhrase(scriptName) {
  const script = String(scriptName || 'build').trim();
  return VERIFY_SCRIPT_PHRASES[script] || `ejecutar la comprobación ${script}`;
}

export function pickDefaultAcceptanceScript(scripts) {
  if (!Array.isArray(scripts) || scripts.length === 0) return 'build';
  if (scripts.includes('build')) return 'build';
  if (scripts.includes('test')) return 'test';
  return scripts[0];
}

export function describePlanStep(step, acceptanceScript = 'build') {
  if (!step || typeof step !== 'object') {
    return 'Voy a completar este paso del plan.';
  }

  const role = String(step.role || '').toLowerCase();
  const rawTask = cleanSentenceFragment(step.task || step.title || '');
  const inputs = Array.isArray(step.inputs) ? step.inputs.filter(Boolean) : [];
  const fileTarget = inputs.length > 0 ? inputs.slice(0, 2).join(' y ') : '';

  if (role === 'verify' || step.agent === 'local-verifier') {
    return `Voy a ${formatVerifyPhrase(step.acceptance || acceptanceScript)}.`;
  }

  if (rawTask) {
    const startsWithVerb = /^(voy a|cambiar|actualizar|agregar|añadir|corregir|revisar|crear|eliminar|comprobar|verificar|ejecutar|editar|modificar)/i.test(rawTask);
    if (/^voy a\b/i.test(rawTask)) return `${rawTask}.`;
    if (startsWithVerb) return `Voy a ${rawTask.charAt(0).toLowerCase()}${rawTask.slice(1)}.`;
    if (role === 'review') return `Voy a revisar que todo esté correcto: ${rawTask}.`;
    if (role === 'fix') return `Voy a corregir lo necesario: ${rawTask}.`;
    return `Voy a ${rawTask.charAt(0).toLowerCase()}${rawTask.slice(1)}.`;
  }

  if (role === 'implement') {
    return fileTarget
      ? `Voy a cambiar ${fileTarget} según tu pedido.`
      : 'Voy a aplicar los cambios pedidos en el proyecto.';
  }
  if (role === 'review') {
    return 'Voy a revisar los cambios antes de terminar.';
  }
  if (role === 'fix') {
    return 'Voy a corregir cualquier error detectado en la comprobación.';
  }
  if (role === 'plan') {
    return 'Voy a preparar los pasos necesarios para completar tu pedido.';
  }

  return 'Voy a ejecutar este paso del plan.';
}

export function summarizeRunOutcome(run, events = [], modifiedFiles = []) {
  if (!run) {
    return { ok: false, variant: 'wait', title: 'Sin resultado', summary: 'Todavía no se ha ejecutado ninguna tarea.' };
  }

  const fileCount = Array.isArray(modifiedFiles) ? modifiedFiles.length : 0;
  const filesClause = fileCount === 1
    ? 'Se actualizó 1 archivo'
    : fileCount > 1
      ? `Se actualizaron ${fileCount} archivos`
      : 'No hubo cambios en archivos';

  if (run.status === 'completed') {
    return {
      ok: true,
      variant: 'ok',
      title: 'Listo',
      summary: `${filesClause} y la comprobación del proyecto pasó sin errores.`,
    };
  }

  if (run.status === 'cancelled') {
    return {
      ok: false,
      variant: 'wait',
      title: 'No se pudo',
      summary: 'La ejecución se canceló antes de terminar.',
    };
  }

  if (run.status === 'baseline_failed') {
    return {
      ok: false,
      variant: 'fail',
      title: 'No se pudo',
      summary: 'El proyecto ya tenía errores antes de empezar, así que no se aplicaron cambios.',
    };
  }

  if (run.status === 'acceptance_manifest_changed') {
    return {
      ok: false,
      variant: 'fail',
      title: 'No se pudo',
      summary: 'Se detuvo la ejecución porque cambió la configuración de comprobación del proyecto.',
    };
  }

  const lastFailure = [...events].reverse().find(ev => ev.type === 'run.failed' || ev.type === 'step.failed');
  const reason = cleanSentenceFragment(lastFailure?.message || run.error || '');

  return {
    ok: false,
    variant: 'fail',
    title: 'No se pudo',
    summary: reason
      ? `Ocurrió un problema durante la ejecución: ${reason}.`
      : 'La comprobación final falló y no se pudo completar el cambio.',
  };
}

export function resolveWorkflowStep({ run, latestPlanMessage }) {
  if (run && ['completed', 'failed', 'cancelled', 'baseline_failed', 'acceptance_manifest_changed'].includes(run.status)) {
    return 'result';
  }
  if (run && (run.status === 'pending' || run.status === 'running')) {
    return 'plan';
  }
  if (latestPlanMessage?.plan) {
    return 'plan';
  }
  return 'start';
}

export function getProjectDisplayName(config) {
  if (!config || config.sourceType !== 'local-project') {
    return 'Plantilla de demostración';
  }
  if (config.projectName && String(config.projectName).trim()) {
    return String(config.projectName).trim();
  }
  const raw = String(config.projectPath || '').trim().replace(/\/+$/, '');
  const parts = raw.split('/').filter(Boolean);
  return parts[parts.length - 1] || 'Proyecto local';
}

export function buildProjectOptions({ conversations = [], savedProjectConfig = null, inspectedProject = null, localProjects = [] } = {}) {
  const options = [
    { id: 'template', name: 'Plantilla de demostración', sourceType: 'template', projectPath: '' },
  ];
  const seenPaths = new Set();

  function addLocal(projectPath, projectName) {
    const cleanPath = String(projectPath || '').trim();
    if (!cleanPath || seenPaths.has(cleanPath)) return;
    seenPaths.add(cleanPath);
    options.push({
      id: `local:${cleanPath}`,
      name: getProjectDisplayName({ sourceType: 'local-project', projectPath: cleanPath, projectName }),
      sourceType: 'local-project',
      projectPath: cleanPath,
    });
  }

  for (const project of localProjects) {
    addLocal(project.projectPath, project.name);
  }
  if (inspectedProject?.projectPath) {
    addLocal(inspectedProject.projectPath, inspectedProject.name);
  }
  if (savedProjectConfig?.sourceType === 'local-project') {
    addLocal(savedProjectConfig.projectPath, savedProjectConfig.projectName);
  }
  for (const conv of conversations) {
    const cfg = conv?.projectConfig;
    if (cfg?.sourceType === 'local-project') {
      addLocal(cfg.projectPath, cfg.projectName);
    }
  }

  return options;
}

export function buildStepProgressMap(events = []) {
  const map = {};
  for (const ev of events) {
    const stepId = ev.step;
    if (!stepId) continue;
    if (ev.type === 'step.started') {
      map[stepId] = { ...(map[stepId] || {}), status: 'running', message: ev.message, time: ev.at?.slice(11, 19) || '' };
    } else if (ev.type === 'step.completed') {
      map[stepId] = { ...(map[stepId] || {}), status: 'completed', message: ev.message, time: ev.at?.slice(11, 19) || '' };
    } else if (ev.type === 'step.failed') {
      map[stepId] = { ...(map[stepId] || {}), status: 'failed', error: ev.message, reason: ev.reason || null, time: ev.at?.slice(11, 19) || '' };
    } else if (ev.type === 'files.changed' && Array.isArray(ev.files)) {
      map[stepId] = { ...(map[stepId] || {}), files: ev.files };
    }
  }
  return map;
}

export function formatRunDuration(startedAt, completedAt) {
  if (!startedAt || !completedAt) return '—';
  const ms = Math.max(0, new Date(completedAt).getTime() - new Date(startedAt).getTime());
  return ms >= 1000 ? `${(ms / 1000).toFixed(1)} s` : `${ms} ms`;
}
