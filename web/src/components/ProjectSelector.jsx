import { useState } from 'react';
import { IconFile } from './Icons.jsx';

export default function ProjectSelector({
  sourceType,
  onSourceTypeChange,
  projectPath,
  project,
  acceptanceScript,
  onAcceptanceScriptChange,
  onInspect,
  onSelectFolder,
  onCreateProject,
  areas = [],
  browse = { path: '', parent: null, folders: [] },
  onBrowse,
  onAddArea,
  onRemoveArea,
  inspecting,
  disabled,
  error,
}) {
  const controlsDisabled = disabled || inspecting;
  const [newName, setNewName] = useState('');
  const [newArea, setNewArea] = useState('');

  async function submitNewProject(event) {
    event.preventDefault();
    const name = newName.trim();
    if (!name || !onCreateProject) return;
    const created = await onCreateProject(name, browse.path);
    if (created) setNewName('');
  }

  async function submitNewArea(event) {
    event.preventDefault();
    const path = newArea.trim();
    if (!path || !onAddArea) return;
    const added = await onAddArea(path);
    if (added) setNewArea('');
  }

  return (
    <section className="project-picker" aria-labelledby="project-picker-title">
      <div className="project-picker-head">
        <div>
          <h2 id="project-picker-title">Proyecto de trabajo</h2>
          <p>Elige la plantilla integrada o una carpeta de un área de trabajo que tú agregaste.</p>
        </div>
        <IconFile />
      </div>

      <div className="source-options" role="radiogroup" aria-label="Fuente del proyecto">
        <label className={sourceType === 'template' ? 'source-option active' : 'source-option'}>
          <input
            type="radio"
            name="project-source"
            value="template"
            checked={sourceType === 'template'}
            onChange={() => onSourceTypeChange('template')}
            disabled={controlsDisabled}
          />
          <span>
            <strong>Plantilla de demostración</strong>
            <small>Usa la validación de contraseña incluida en OmniPilot.</small>
          </span>
        </label>
        <label className={sourceType === 'local-project' ? 'source-option active' : 'source-option'}>
          <input
            type="radio"
            name="project-source"
            value="local-project"
            checked={sourceType === 'local-project'}
            onChange={() => onSourceTypeChange('local-project')}
            disabled={controlsDisabled}
          />
          <span>
            <strong>Proyecto local</strong>
            <small>Trabaja sobre una copia dentro del workspace temporal.</small>
          </span>
        </label>
      </div>

      {sourceType === 'template' ? (
        <div className="project-field-grid">
          <label htmlFor="template-acceptance">Prueba de aceptación</label>
          <select id="template-acceptance" value="password-test" disabled={controlsDisabled}>
            <option value="password-test">Validación de contraseña integrada</option>
          </select>
        </div>
      ) : (
        <div className="local-project-fields">
          <div className="workspace-areas">
            <p className="projects-root">Áreas de trabajo que agregaste</p>
            {areas.length === 0 && <p className="muted">Aún no hay áreas. Agrega una carpeta abajo.</p>}
            <ul className="area-list">
              {areas.map(area => (
                <li key={area.projectPath}>
                  <code title={area.projectPath}>{area.name}</code>
                  <div className="inline-actions">
                    <button type="button" className="secondary sm" onClick={() => onBrowse(area.projectPath)} disabled={controlsDisabled}>Abrir</button>
                    <button type="button" className="secondary sm" onClick={() => onRemoveArea(area.projectPath)} disabled={controlsDisabled}>Quitar</button>
                  </div>
                </li>
              ))}
            </ul>
            <form className="new-project-row" onSubmit={submitNewArea}>
              <div className="project-path-field">
                <label htmlFor="new-area-path">Agregar área (ruta absoluta)</label>
                <input
                  id="new-area-path"
                  type="text"
                  value={newArea}
                  onChange={event => setNewArea(event.target.value)}
                  placeholder="/Users/tu-nombre/Desktop/imagenes"
                  autoComplete="off"
                  spellCheck="false"
                  disabled={controlsDisabled}
                />
              </div>
              <button type="submit" className="secondary" disabled={controlsDisabled || !newArea.trim()}>Agregar área</button>
            </form>
          </div>

          {browse.path !== '' && (
            <div className="folder-browser" aria-label="Carpetas del área">
              <p className="projects-root"><code title={browse.path}>{browse.path}</code></p>
              <div className="inline-actions">
                <button type="button" className="secondary sm" onClick={() => onBrowse(browse.parent)} disabled={controlsDisabled}>Subir</button>
                <button type="button" className="primary sm" onClick={() => onSelectFolder(browse.path)} disabled={controlsDisabled}>Usar esta carpeta</button>
              </div>
              <ul className="area-list">
                {browse.folders.map(folder => (
                  <li key={folder.projectPath}>
                    <span>
                      {folder.name}
                      {folder.hasPackageJson && <small className="muted"> · package.json</small>}
                    </span>
                    <div className="inline-actions">
                      <button type="button" className="secondary sm" onClick={() => onBrowse(folder.projectPath)} disabled={controlsDisabled}>Abrir</button>
                      <button type="button" className="secondary sm" onClick={() => onSelectFolder(folder.projectPath)} disabled={controlsDisabled}>Usar</button>
                    </div>
                  </li>
                ))}
              </ul>
              {browse.folders.length === 0 && <p className="muted">Esta carpeta no tiene subcarpetas.</p>}
              <form className="new-project-row" onSubmit={submitNewProject}>
                <div className="project-path-field">
                  <label htmlFor="new-project-name">Crear proyecto nuevo aquí</label>
                  <input
                    id="new-project-name"
                    type="text"
                    value={newName}
                    onChange={event => setNewName(event.target.value)}
                    placeholder="mi-app"
                    autoComplete="off"
                    spellCheck="false"
                    disabled={controlsDisabled}
                  />
                </div>
                <button type="submit" className="secondary" disabled={controlsDisabled || !newName.trim()}>Crear carpeta</button>
              </form>
            </div>
          )}

          {error && <p className="error" role="alert">{error}</p>}

          {project && (
            <div className="project-inspection" aria-live="polite">
              <div className="between">
                <div>
                  <strong>{project.name}</strong>
                  <p className="muted mono-inline">{projectPath || project.projectPath}</p>
                </div>
                <span className={project.isGitRepository ? 'badge ok' : 'badge wait'}>
                  {project.isGitRepository ? 'Repositorio Git' : 'Sin Git de origen'}
                </span>
              </div>
              {project.noPackage ? (
                <p className="warn-note" role="note">
                  Sin package.json: las ejecuciones en esta carpeta no tienen prueba de aceptación. Los cambios se marcan como no verificados.
                </p>
              ) : (
                <>
                  <label htmlFor="local-acceptance">Prueba de aceptación</label>
                  <select
                    id="local-acceptance"
                    value={acceptanceScript}
                    onChange={event => onAcceptanceScriptChange(event.target.value)}
                    disabled={controlsDisabled || project.scripts.length === 0}
                  >
                    <option value="">Selecciona un script</option>
                    {project.scripts.map(script => <option key={script} value={script}>{script}</option>)}
                  </select>
                  {project.scripts.length === 0 && (
                    <p className="error">Este package.json no contiene scripts disponibles.</p>
                  )}
                </>
              )}
            </div>
          )}
          {!project && projectPath && (
            <button type="button" className="secondary" onClick={onInspect} disabled={controlsDisabled}>
              {inspecting ? 'Inspeccionando...' : 'Inspeccionar proyecto'}
            </button>
          )}
        </div>
      )}

      <p className="copy-note">OmniPilot trabaja sobre una copia temporal. Tu proyecto original no se modifica.</p>
    </section>
  );
}
