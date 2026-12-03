import { useEffect, useState } from 'react';

// Lista reutilizable de mensajes pendientes: permite editar o cancelar antes de que se envíen.
export default function QueuedMessages({ items, onEdit, onCancel, onEditingChange }) {
  const [editingId, setEditingId] = useState(null);
  const [draft, setDraft] = useState('');

  // Mientras se edita un mensaje, la cola no debe enviarlo.
  useEffect(() => {
    onEditingChange?.(editingId !== null);
  }, [editingId]);

  function startEdit(item) {
    setEditingId(item.id);
    setDraft(item.text);
  }

  function saveEdit(event, id) {
    event.preventDefault();
    const text = draft.trim();
    if (text) onEdit?.(id, text);
    setEditingId(null);
  }

  return (
    <section className="queued-messages" aria-label="Mensajes en cola">
      <p className="muted">En cola ({items.length}). Se envían en orden cuando termine la ejecución actual.</p>
      <ol>
        {items.map(item => (
          <li key={item.id}>
            {editingId === item.id ? (
              <form className="queued-edit" onSubmit={event => saveEdit(event, item.id)}>
                <textarea
                  rows="2"
                  value={draft}
                  onChange={event => setDraft(event.target.value)}
                  aria-label="Editar mensaje en cola"
                />
                <div className="inline-actions">
                  <button type="submit" className="primary sm" disabled={!draft.trim()}>Guardar</button>
                  <button type="button" className="secondary sm" onClick={() => setEditingId(null)}>Cancelar edición</button>
                </div>
              </form>
            ) : (
              <>
                <span className="queued-text">{item.text}</span>
                <div className="inline-actions">
                  <button type="button" className="secondary sm" onClick={() => startEdit(item)}>Editar</button>
                  <button type="button" className="secondary sm" onClick={() => onCancel?.(item.id)}>Cancelar</button>
                </div>
              </>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}
