export function PrimaryButton({ children, className = '', ...props }) {
  return <button type="button" className={`primary ${className}`.trim()} {...props}>{children}</button>;
}

export function SecondaryButton({ children, className = '', ...props }) {
  return <button type="button" className={`secondary ${className}`.trim()} {...props}>{children}</button>;
}

export function StepCard({ number, children, status }) {
  return (
    <li className="workflow-step">
      <span className="mono-step">{number}</span>
      <span>{children}</span>
      {status && <span className={`badge ${status.className || ''}`}>{status.label}</span>}
    </li>
  );
}

export function StatusMessage({ variant = 'wait', title, children }) {
  return (
    <div className={`workflow-status ${variant}`} role="status">
      <strong>{title}</strong>
      {children && <p>{children}</p>}
    </div>
  );
}

export function ProjectSelect({ projects, value, onChange, disabled }) {
  return (
    <label className="workflow-project" htmlFor="workflow-project">
      <span>Proyecto</span>
      <select id="workflow-project" value={value} onChange={event => onChange(event.target.value)} disabled={disabled}>
        {projects.map(project => <option key={project.id} value={project.id}>{project.name}</option>)}
      </select>
    </label>
  );
}

export function AdvancedPanel({ children }) {
  return <details className="workflow-advanced"><summary>Avanzado</summary>{children}</details>;
}
