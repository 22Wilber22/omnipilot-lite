import { useEffect, useRef, useState } from 'react';
import { apiRequest, fetchRunArtifact, streamRunEvents } from './apiClient.js';
import { IconLogo, IconSettings } from './components/Icons.jsx';
import ChatsDrawer from './components/ChatsDrawer.jsx';
import SettingsDrawer from './components/SettingsDrawer.jsx';
import ChatWorkspace from './components/ChatWorkspace.jsx';
import AdvancedSection from './components/AdvancedSection.jsx';
import {
  buildProjectOptions,
  pickDefaultAcceptanceScript,
} from './utils/workflowCopy.js';

const TERMINAL_EVENTS = new Set(['run.completed', 'run.failed', 'run.cancelled']);
const SESSION_TOKEN_KEY = 'omnipilot.sessionToken';
const SAFE_PROJECT_PATH = /^[\p{L}\p{N}._/ -]*$/u;

const INITIAL_SKILLS = [
  { id: 'orchestrator-driven-development', name: 'ODD · Orchestrator-Driven Development', description: 'Planifica, delega, supervisa, verifica y deja evidencia.', status: 'active' },
  { id: 'clean-code', name: 'Código limpio', description: 'Cambios pequeños, nombres claros y sin complejidad extra.', status: 'active' },
  { id: 'focused-changes', name: 'Cambios enfocados', description: 'Limita las ediciones a los archivos necesarios de la tarea.', status: 'active' },
  { id: 'ahorro-tokens', name: 'Ahorro de tokens', description: 'Respuestas y contexto mínimos para cambios pequeños.', status: 'suggested' },
  { id: 'controlled-fix', name: 'Corrección controlada', description: 'Un único intento de corrección guiado por el error real.', status: 'installed' },
  { id: 'security-review', name: 'Revisión de seguridad', description: 'Verifica rutas, entradas y ausencia de comandos inseguros.', status: 'suggested' },
  { id: 'reusable-components', name: 'Componentes reutilizables', description: 'Favorece piezas pequeñas con una sola responsabilidad.', status: 'suggested' },
];

export default function App() {
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [chatsOpen, setChatsOpen] = useState(false);
  const chatsBtnRef = useRef(null);
  const [token, setToken] = useState('');
  const [mode, setMode] = useState('codex');
  const [composerText, setComposerText] = useState('');
  const [queue, setQueue] = useState([]);
  const [queueEditing, setQueueEditing] = useState(false);

  function editQueued(id, text) {
    setQueue(current => current.map(item => (item.id === id ? { ...item, text } : item)));
  }

  function cancelQueued(id) {
    setQueue(current => current.filter(item => item.id !== id));
  }
  const [skills, setSkills] = useState(INITIAL_SKILLS);
  const [usageLevels, setUsageLevels] = useState({ codex: 'Medio', antigravity: 'Bajo' });
  const [budgets, setBudgets] = useState({ codex: 40000, antigravity: 20000 });
  const [diagnostics, setDiagnostics] = useState(null);
  const [sourceType, setSourceType] = useState('template');
  const [projectPath, setProjectPath] = useState('');
  const [inspectedProject, setInspectedProject] = useState(null);
  const [localProjects, setLocalProjects] = useState([]);
  const [workspaceAreas, setWorkspaceAreas] = useState([]);
  const [browse, setBrowse] = useState({ path: '', parent: null, folders: [] });
  // Cambia al empezar una tarea nueva: remonta Avanzado y lo deja plegado.
  const [advancedResetKey, setAdvancedResetKey] = useState(0);
  const [acceptanceScript, setAcceptanceScript] = useState('build');
  const [dependencyInstallMode, setDependencyInstallMode] = useState('safe');
  const [inspectingProject, setInspectingProject] = useState(false);
  const [projectError, setProjectError] = useState('');

  const [conversations, setConversations] = useState([]);
  const [activeConvId, setActiveConvId] = useState(null);
  const [messages, setMessages] = useState([]);
  const [pendingAction, setPendingAction] = useState(null);
  const [run, setRun] = useState(null);
  const runActive = Boolean(run && (run.status === 'running' || run.status === 'pending'));
  const [events, setEvents] = useState([]);
  const [sending, setSending] = useState(false);
  const [targetScope, setTargetScope] = useState('');
  const [savedProjectConfig, setSavedProjectConfig] = useState(null);
  const [chatSettings, setChatSettings] = useState({ chatProvider: 'auto', chatModel: null, chatStyle: 'fast', tokenLevel: 'low', modoAhorro: false, roles: { plan: 'auto', review: 'auto', implement: 'auto', fix: 'auto' }, usageLevels: { codex: 'medio', antigravity: 'bajo', claude: 'bajo' } });
  const roles = chatSettings.roles ?? { plan: 'auto', review: 'auto', implement: 'auto', fix: 'auto' };
  const [availableModels, setAvailableModels] = useState({ antigravity: [] });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [detachedRun, setDetachedRun] = useState(false);
  const streamAbortRef = useRef(null);

  useEffect(() => () => streamAbortRef.current?.abort(), []);

  useEffect(() => {
    const stored = window.sessionStorage.getItem(SESSION_TOKEN_KEY);
    if (!stored) return;
    setToken(stored);
    checkConnection(stored, true);
  }, []);
  useEffect(() => {
    if (sourceType === 'local-project' && mode !== 'codex') setMode('codex');
  }, [sourceType, mode]);

  // Mensajes escritos mientras corre una ejecución: se envían en orden cuando termina.
  // Si la ejecución se cancela, la cola espera a que el usuario decida.
  useEffect(() => {
    if (runActive || sending || busy || queueEditing || queue.length === 0 || !diagnostics) return;
    if (run?.status === 'cancelled') return;
    const [next, ...rest] = queue;
    setQueue(rest);
    handleSendMessage(next.text);
  }, [runActive, sending, busy, queue, queueEditing, run?.status, diagnostics]);

  async function refreshConversationList(currentToken = token) {
    const data = await apiRequest(currentToken, '/api/conversations');
    const list = data?.conversations ?? [];
    setConversations(list);
    return list;
  }

  // knownProject: resultado real de la inspección, si lo hay. Sin él no se inventa el dato de Git.
  function applyProjectConfig(cfg, knownProject = null) {
    if (!cfg) return;
    setSavedProjectConfig(cfg);
    setSourceType(cfg.sourceType);
    setTargetScope(cfg.targetScope || '');
    setDependencyInstallMode(cfg.dependencyInstallMode === 'approved-scripts' ? 'approved-scripts' : 'safe');
    if (cfg.sourceType === 'local-project') {
      setProjectPath(cfg.projectPath || '');
      setAcceptanceScript(cfg.acceptanceScript || '');
      setInspectedProject(knownProject?.projectPath === cfg.projectPath
        ? knownProject
        : {
          name: cfg.projectName || cfg.projectPath,
          projectPath: cfg.projectPath,
          scripts: cfg.acceptanceScript ? [cfg.acceptanceScript] : [],
          isGitRepository: false,
        });
    } else {
      setProjectPath('');
      setAcceptanceScript('');
      setInspectedProject(null);
    }
  }

  async function saveProjectConfig(convId, cfg, currentToken = token) {
    if (!convId || !currentToken) return null;
    const res = await apiRequest(currentToken, `/api/conversations/${convId}/project-config`, {
      method: 'PUT',
      body: cfg,
    });
    return res?.projectConfig ?? null;
  }

  async function openConversation(id, currentToken = token) {
    streamAbortRef.current?.abort();
    const conv = await apiRequest(currentToken, `/api/conversations/${id}`);
    setActiveConvId(conv.id);
    setQueue([]);
    setDetachedRun(false);
    setMessages(conv.messages ?? []);
    if (conv.projectConfig) applyProjectConfig(conv.projectConfig);
    const lastRunId = conv.runIds?.at(-1);
    if (lastRunId) {
      try {
        const latestRun = await apiRequest(currentToken, `/api/runs/${lastRunId}`);
        setRun(latestRun);
        setEvents(latestRun.events ?? []);
        if (latestRun.status === 'running') startSse(latestRun.id, conv.id, currentToken);
      } catch {
        setRun(null);
        setEvents([]);
      }
    } else {
      setRun(null);
      setEvents([]);
    }
  }

  async function checkConnection(overrideToken, silent = false) {
    const candidate = typeof overrideToken === 'string' ? overrideToken : token;
    if (!candidate.trim()) return;
    try {
      setBusy(true);
      setError('');
      const diag = await apiRequest(candidate, '/api/diagnostics');
      window.sessionStorage.setItem(SESSION_TOKEN_KEY, candidate);
      setDiagnostics(diag);
      apiRequest(candidate, '/api/settings').then(data => {
        if (data?.settings) setChatSettings(data.settings);
        if (data?.availableModels) setAvailableModels(data.availableModels);
      }).catch(() => {});
      const list = await refreshConversationList(candidate);
      if (list.length > 0) {
        await openConversation(list[0].id, candidate);
      }
    } catch (e) {
      // Solo se olvida el token si el servidor lo rechaza; un fallo de red o de arranque no lo borra.
      if (e.status === 401 || e.status === 403) window.sessionStorage.removeItem(SESSION_TOKEN_KEY);
      setDiagnostics(null);
      if (!silent) {
        setError(
          /Failed to fetch|NetworkError/i.test(e.message)
            ? 'No se pudo conectar con el servidor local. Verifica que esté activo y pega el token actual.'
            : e.message,
        );
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleUpdateChatSettings(patch) {
    try {
      const res = await apiRequest(token, '/api/settings', { method: 'PUT', body: patch });
      if (res?.settings) setChatSettings(res.settings);
    } catch (e) {
      setError(e.message);
    }
  }

  function handleDisconnect() {
    streamAbortRef.current?.abort();
    window.sessionStorage.removeItem(SESSION_TOKEN_KEY);
    setToken('');
    setDiagnostics(null);
    setConversations([]);
    setActiveConvId(null);
    setMessages([]);
    setRun(null);
    setEvents([]);
    setSavedProjectConfig(null);
    setError('');
  }

  function startSse(runId, convId, currentToken = token) {
    streamAbortRef.current?.abort();
    const ac = new AbortController();
    streamAbortRef.current = ac;
    streamRunEvents(currentToken, runId, {
      signal: ac.signal,
      onEvent(ev) {
        setEvents(prev => (prev.some(x => x.seq === ev.seq) ? prev : [...prev, ev]));
        if (ev.type === 'delegation.phase' && ev.delegation) {
          setRun(current => current ? {
            ...current,
            memory: {
              ...current.memory,
              delegation: (current.memory?.delegation ?? []).map(item => (
                item.phase === ev.delegation.phase ? ev.delegation : item
              )),
            },
          } : current);
        }
        if (TERMINAL_EVENTS.has(ev.type)) {
          ac.abort();
          apiRequest(currentToken, `/api/runs/${runId}`).then(latest => {
            setRun(latest);
            if (Array.isArray(latest.events)) setEvents(latest.events);
          }).catch(() => {});
          if (convId) {
            apiRequest(currentToken, `/api/conversations/${convId}`).then(c => setMessages(c.messages ?? [])).catch(() => {});
            refreshConversationList(currentToken).catch(() => {});
          }
        }
      },
      onError(err) {
        setError(err.message);
      },
    });
  }

  async function handleResolvePendingAction(action) {
    if (!activeConvId) return;
    try {
      setSending(true);
      setError('');
      const label = action === 'prepare-plan' ? 'Preparar plan' : 'Trabajar en código';
      const res = await apiRequest(token, `/api/conversations/${activeConvId}/messages`, {
        method: 'POST',
        body: { text: label, intent: 'chat', resolveAction: action },
      });
      setMessages(res.conversation.messages ?? []);
      setPendingAction(res.conversation.pendingAction ?? null);
      await refreshConversationList();
    } catch (e) {
      setError(e.message);
    } finally {
      setSending(false);
    }
  }

  async function handleRetryMessage(messageId) {
    if (!activeConvId || !messageId) return;
    try {
      setSending(true);
      setError('');
      const res = await apiRequest(token, `/api/conversations/${activeConvId}/messages/${encodeURIComponent(messageId)}/retry`, {
        method: 'POST',
        body: { orchestratorProvider: roles.plan === 'auto' ? undefined : roles.plan },
      });
      setMessages(res.conversation.messages ?? []);
      setPendingAction(res.conversation.pendingAction ?? null);
    } catch (e) {
      setError(e.message);
    } finally {
      setSending(false);
    }
  }

  async function handleNewTask() {
    if (!diagnostics) return;
    try {
      setAdvancedResetKey(k => k + 1);
      setBusy(true);
      setError('');
      streamAbortRef.current?.abort();
      const suggestedConfig = sourceType === 'local-project' && inspectedProject && acceptanceScript
        ? { sourceType: 'local-project', projectPath: inspectedProject.projectPath, acceptanceScript }
        : { sourceType: 'template' };
      const conv = await apiRequest(token, '/api/conversations', {
        method: 'POST',
        body: { projectConfig: suggestedConfig },
      });
      setActiveConvId(conv.id);
      setMessages([]);
      setPendingAction(null);
      setRun(null);
      setEvents([]);
      setDetachedRun(false);
      if (conv.projectConfig) applyProjectConfig(conv.projectConfig);
      await refreshConversationList();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleSendMessage(text) {
    if (runActive) {
      setQueue(current => [...current, { id: `q-${Date.now()}-${current.length}`, text }]);
      setComposerText('');
      return true;
    }
    try {
      setSending(true);
      setError('');
      let convId = activeConvId;
      if (!convId) {
        const created = await apiRequest(token, '/api/conversations', { method: 'POST' });
        convId = created.id;
        setActiveConvId(convId);
      }
      if (sourceType === 'local-project' && inspectedProject && acceptanceScript) {
        const saved = await saveProjectConfig(convId, {
          sourceType: 'local-project',
          projectPath: inspectedProject.projectPath,
          acceptanceScript,
          targetScope,
          dependencyInstallMode,
        });
        if (saved) applyProjectConfig(saved);
      } else if (sourceType === 'template') {
        const saved = await saveProjectConfig(convId, { sourceType: 'template', targetScope });
        if (saved) applyProjectConfig(saved);
      }
      const res = await apiRequest(token, `/api/conversations/${convId}/messages`, {
        method: 'POST',
        body: {
          text,
          intent: 'chat',
          orchestratorProvider: roles.plan === 'auto' ? undefined : roles.plan,
          mode: sourceType === 'local-project' ? 'codex' : mode,
          budgets,
        },
      });
      setComposerText('');
      setMessages(res.conversation.messages ?? []);
      setPendingAction(res.conversation.pendingAction ?? null);
      if (res.run) {
        setRun(res.run);
        setEvents(res.run.events ?? []);
      }
      setDetachedRun(false);
      await refreshConversationList();
      return true;
    } catch (e) {
      setError(e.message);
      return false;
    } finally {
      setSending(false);
    }
  }

  async function approveRun(targetRun = run) {
    if (!targetRun || targetRun.status !== 'pending') return;
    try {
      setBusy(true);
      setError('');
      await apiRequest(token, `/api/runs/${targetRun.id}/approve`, { method: 'POST' });
      setRun(prev => (prev ? { ...prev, status: 'running' } : { ...targetRun, status: 'running' }));
      startSse(targetRun.id, detachedRun ? null : activeConvId);
      await refreshConversationList();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleApproveAndRun(sourceMessageId, editedPlan = null) {
    if (run && run.status === 'pending') {
      await approveRun(run);
      return;
    }
    if (!activeConvId || !sourceMessageId) return;
    if (sourceType === 'local-project' && (!inspectedProject || !acceptanceScript)) {
      setError('Elige un área de trabajo y una carpeta en Avanzado → Proyecto de trabajo antes de dejar la tarea.');
      return;
    }
    try {
      setBusy(true);
      setError('');
      const saved = await saveProjectConfig(
        activeConvId,
        sourceType === 'local-project'
          ? { sourceType: 'local-project', projectPath: inspectedProject.projectPath, acceptanceScript: acceptanceScript || 'build', targetScope, dependencyInstallMode }
          : { sourceType: 'template', targetScope },
      );
      if (saved) applyProjectConfig(saved);
      const activeSkillIds = skills.filter(s => s.status === 'active').map(s => s.id);
      const res = await apiRequest(token, `/api/conversations/${activeConvId}/convert-to-task`, {
        method: 'POST',
        body: {
          sourceMessageId,
          mode: sourceType === 'local-project' ? 'codex' : mode,
          budgets,
          activeSkills: activeSkillIds,
          ...(editedPlan ? { plan: editedPlan } : {}),
        },
      });
      setMessages(res.conversation.messages ?? []);
      if (res.run) {
        setRun(res.run);
        setEvents(res.run.events ?? []);
        if (res.run.status === 'pending') {
          await apiRequest(token, `/api/runs/${res.run.id}/approve`, { method: 'POST' });
          setRun({ ...res.run, status: 'running' });
          startSse(res.run.id, activeConvId);
        }
      }
      await refreshConversationList();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  function changeSourceType(nextType) {
    setSourceType(nextType);
    setProjectPath('');
    setInspectedProject(null);
    setAcceptanceScript('build');
    setProjectError('');
  }

  function changeProjectPath(nextPath) {
    const parts = nextPath.split('/');
    const unsafe = nextPath.startsWith('/')
      || /^[A-Za-z]:[\\/]/.test(nextPath)
      || parts.includes('..')
      || !SAFE_PROJECT_PATH.test(nextPath);
    if (unsafe) {
      setProjectError('Escribe solo el nombre de la carpeta del proyecto, sin rutas ni “..”.');
      return;
    }
    setProjectPath(nextPath);
    setInspectedProject(null);
    setAcceptanceScript('build');
    setProjectError('');
  }

  async function inspectProject(pathOverride) {
    const targetPath = (typeof pathOverride === 'string' ? pathOverride : projectPath).trim();
    if (!targetPath) return null;
    try {
      setInspectingProject(true);
      setProjectError('');
      const project = await apiRequest(token, '/api/projects/inspect', {
        method: 'POST',
        body: { projectPath: targetPath },
      });
      const defaultScript = project.noPackage ? 'sin-prueba-de-aceptacion' : pickDefaultAcceptanceScript(project.scripts);
      setInspectedProject(project);
      setAcceptanceScript(defaultScript);
      return { project, acceptanceScript: defaultScript };
    } catch (inspectionError) {
      setInspectedProject(null);
      setAcceptanceScript('build');
      const message = inspectionError.message.includes('PROJECTS_ROOT no existe')
        ? 'La carpeta ~/OmniPilotProjects no existe o no está disponible.'
        : inspectionError.message;
      setProjectError(message);
      return null;
    } finally {
      setInspectingProject(false);
    }
  }

  async function loadAreas() {
    const data = await apiRequest(token, '/api/workspace-areas/folders');
    setWorkspaceAreas(data.folders ?? []);
  }

  async function browseTo(path) {
    if (!path) {
      setBrowse({ path: '', parent: null, folders: [] });
      return;
    }
    try {
      setProjectError('');
      setBrowse(await apiRequest(token, `/api/workspace-areas/folders?path=${encodeURIComponent(path)}`));
    } catch (browseError) {
      setProjectError(browseError.message);
    }
  }

  async function addWorkspaceArea(path) {
    try {
      setProjectError('');
      await apiRequest(token, '/api/workspace-areas', { method: 'POST', body: { path } });
      await loadAreas();
      return true;
    } catch (addError) {
      setProjectError(addError.message);
      return false;
    }
  }

  async function removeWorkspaceArea(path) {
    try {
      setProjectError('');
      await apiRequest(token, '/api/workspace-areas/remove', { method: 'POST', body: { path } });
      await loadAreas();
      setBrowse({ path: '', parent: null, folders: [] });
    } catch (removeError) {
      setProjectError(removeError.message);
    }
  }

  async function createProject(name, parentPath = '') {
    try {
      setInspectingProject(true);
      setProjectError('');
      const created = await apiRequest(token, '/api/projects/create', {
        method: 'POST',
        body: { name, parentPath },
      });
      await handleSelectProjectOption(`local:${created.projectPath}`);
      await browseTo(parentPath);
      return true;
    } catch (createError) {
      setProjectError(createError.message);
      return false;
    } finally {
      setInspectingProject(false);
    }
  }

  async function handleSelectProjectOption(optionId) {
    if (optionId === 'template') {
      changeSourceType('template');
      if (activeConvId) {
        const saved = await saveProjectConfig(activeConvId, { sourceType: 'template', targetScope });
        if (saved) applyProjectConfig(saved);
      }
      return;
    }
    if (optionId.startsWith('local:')) {
      const nextPath = optionId.slice(6);
      setSourceType('local-project');
      setProjectPath(nextPath);
      const result = await inspectProject(nextPath);
      if (result && activeConvId) {
        const saved = await saveProjectConfig(activeConvId, {
          sourceType: 'local-project',
          projectPath: result.project.projectPath,
          acceptanceScript: result.acceptanceScript,
          targetScope,
          dependencyInstallMode,
        });
        if (saved) applyProjectConfig(saved, result.project);
      }
    }
  }

  async function handleSaveAdvancedProjectConfig() {
    try {
      setBusy(true);
      setError('');
      let convId = activeConvId;
      if (!convId && diagnostics) {
        const created = await apiRequest(token, '/api/conversations', { method: 'POST' });
        convId = created.id;
        setActiveConvId(convId);
      }
      const cfg = sourceType === 'local-project'
        ? { sourceType: 'local-project', projectPath: inspectedProject.projectPath, acceptanceScript: acceptanceScript || 'build', targetScope, dependencyInstallMode }
        : { sourceType: 'template', targetScope };
      const saved = await saveProjectConfig(convId, cfg);
      if (saved) applyProjectConfig(saved);
      await refreshConversationList();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleLoadPatch(runId) {
    const { blob } = await fetchRunArtifact(token, `/api/runs/${encodeURIComponent(runId)}/patch`, {
      expectedContentType: 'text/x-diff',
      fallbackFilename: `omnipilot-changes-${runId}.diff`,
    });
    return blob.text();
  }

  async function downloadRunArtifact(path, expectedContentType, fallbackFilename) {
    if (!token) return;
    setError('');
    try {
      const { blob, filename } = await fetchRunArtifact(token, path, { expectedContentType, fallbackFilename });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (e) {
      setError(e.message || 'No se pudo descargar el archivo');
    }
  }

  async function cancelActiveRun() {
    if (!run || run.status !== 'running') return;
    try {
      setBusy(true);
      setError('');
      await apiRequest(token, `/api/runs/${run.id}/cancel`, { method: 'POST' });
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  const lastStarted = [...events].reverse().find(e => e.type === 'step.started');
  const activeAgent = run?.status === 'running' ? (lastStarted?.agent ?? '') : '';
  const projectOptions = buildProjectOptions({ conversations, savedProjectConfig, inspectedProject, localProjects });
  const selectedProjectId = sourceType === 'local-project' && (inspectedProject?.projectPath || projectPath)
    ? `local:${inspectedProject?.projectPath || projectPath}`
    : 'template';
  useEffect(() => {
    if (!token) return;
    loadAreas().catch(() => setWorkspaceAreas([]));
  }, [token]);

  useEffect(() => {
    if (!token) return;
    apiRequest(token, '/api/projects')
      .then(data => setLocalProjects(data.projects ?? []))
      .catch(() => setLocalProjects([]));
  }, [token]);

  useEffect(() => {
    const locked = chatsOpen || settingsOpen;
    document.body.style.overflow = locked ? 'hidden' : '';
    return () => { document.body.style.overflow = ''; };
  }, [chatsOpen, settingsOpen]);

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <IconLogo size={20} />
          <strong>OmniPilot <span>Lite</span></strong>
        </div>
        <div className="topbar-right">
          {diagnostics && <span className="status-pill">Conectado</span>}
          <button
            ref={chatsBtnRef}
            type="button"
            className="secondary sm"
            onClick={() => setChatsOpen(v => !v)}
            aria-expanded={chatsOpen}
            aria-controls="chats-drawer"
            aria-label="Mostrar u ocultar historial de tareas"
          >
            Historial
          </button>
          <button
            type="button"
            className="secondary sm"
            onClick={() => setSettingsOpen(true)}
            aria-label="Abrir conexión"
          >
            <IconSettings /> Conexión
          </button>
        </div>
      </header>

      <main className="workflow-main">
        <ChatWorkspace
          connected={Boolean(diagnostics)}
          diagnostics={diagnostics}
          mode={mode}
          chatSettings={chatSettings}
          composerText={composerText}
          setComposerText={setComposerText}
          messages={messages}
          pendingAction={pendingAction}
          run={run}
          events={events}
          skills={skills}
          onSendMessage={handleSendMessage}
          queue={queue}
          onEditQueued={editQueued}
          onCancelQueued={cancelQueued}
          onQueueEditingChange={setQueueEditing}
          onConvertToTask={handleApproveAndRun}
          onResolvePendingAction={handleResolvePendingAction}
          onRetryMessage={handleRetryMessage}
          onApprove={approveRun}
          onCancel={cancelActiveRun}
          onNewTask={handleNewTask}
          onLoadPatch={handleLoadPatch}
          onDownloadPatch={runId => downloadRunArtifact(`/api/runs/${encodeURIComponent(runId)}/patch`, 'text/x-diff', `omnipilot-changes-${runId}.diff`)}
          onDownloadEvidence={runId => downloadRunArtifact(`/api/runs/${encodeURIComponent(runId)}/evidence`, 'application/json', `omnipilot-evidence-${runId}.json`)}
          onOpenSettings={() => setSettingsOpen(true)}
          onFocusProject={() => document.getElementById('workflow-project')?.focus()}
          projectConfig={{
            project: inspectedProject,
            savedConfig: savedProjectConfig,
            ready: sourceType === 'template' || Boolean(inspectedProject && acceptanceScript),
          }}
          projects={projectOptions}
          selectedProjectId={selectedProjectId}
          onProjectChange={handleSelectProjectOption}
          sending={sending}
          busy={busy}
          error={error}
        />

        <AdvancedSection
          key={advancedResetKey}
          diagnostics={diagnostics}
          run={run}
          events={events}
          activeAgent={activeAgent}
          chatSettings={chatSettings}
          savedProjectConfig={savedProjectConfig}
          roles={roles}
          budgets={budgets}
          setBudgets={setBudgets}
          mode={mode}
          setMode={setMode}
          onUpdateChatSettings={handleUpdateChatSettings}
          projectConfig={{
            sourceType,
            onSourceTypeChange: changeSourceType,
            projectPath,
            onProjectPathChange: changeProjectPath,
            project: inspectedProject,
            acceptanceScript,
            onAcceptanceScriptChange: setAcceptanceScript,
            onInspect: () => inspectProject(),
            onCreateProject: createProject,
            areas: workspaceAreas,
            browse,
            onBrowse: browseTo,
            onAddArea: addWorkspaceArea,
            onRemoveArea: removeWorkspaceArea,
            onSelectFolder: path => handleSelectProjectOption(`local:${path}`),
            inspecting: inspectingProject,
            error: projectError,
          }}
          targetScope={targetScope}
          setTargetScope={setTargetScope}
          dependencyInstallMode={dependencyInstallMode}
          setDependencyInstallMode={setDependencyInstallMode}
          onSaveProjectConfig={handleSaveAdvancedProjectConfig}
          busy={busy}
        />
      </main>

      <ChatsDrawer
        open={chatsOpen}
        onClose={() => setChatsOpen(false)}
        returnFocusRef={chatsBtnRef}
        items={conversations}
        activeId={activeConvId}
        connected={Boolean(diagnostics)}
        onNewTask={handleNewTask}
        onSelect={id => openConversation(id).catch(e => setError(e.message))}
        onOpenSettings={() => setSettingsOpen(true)}
        busy={busy}
      />

      <SettingsDrawer
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        token={token}
        setToken={setToken}
        mode={mode}
        setMode={setMode}
        diagnostics={diagnostics}
        onCheckConnection={() => checkConnection()}
        onDisconnect={handleDisconnect}
        roles={roles}
        skills={skills}
        setSkills={setSkills}
        usageLevels={usageLevels}
        setUsageLevels={setUsageLevels}
        budgets={budgets}
        setBudgets={setBudgets}
        chatSettings={chatSettings}
        availableModels={availableModels}
        onUpdateChatSettings={handleUpdateChatSettings}
        busy={busy}
        error={error}
      />
    </div>
  );
}
