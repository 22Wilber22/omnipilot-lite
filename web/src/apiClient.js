export const API = 'http://127.0.0.1:4317';
const SAFE_FILENAME_RE = /^[A-Za-z0-9._-]+$/;

export async function fetchRunArtifact(token, path, { expectedContentType, fallbackFilename, fetchImpl = fetch } = {}) {
  const res = await fetchImpl(API + path, {
    method: 'GET',
    headers: { 'X-Omni-Token': token },
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error || `No se pudo descargar (${res.status})`);
  }
  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  if (contentType.includes('text/html')) {
    throw new Error('La descarga recibió una respuesta inesperada de la interfaz local.');
  }
  if (expectedContentType && !contentType.includes(expectedContentType)) {
    throw new Error('Tipo de archivo inesperado en la descarga.');
  }
  const cd = res.headers.get('content-disposition') || '';
  const match = cd.match(/filename="([^"]+)"/);
  const candidate = match?.[1] || '';
  const filename = SAFE_FILENAME_RE.test(candidate) && !candidate.includes('..')
    ? candidate
    : fallbackFilename;
  const blob = await res.blob();
  return { blob, filename };
}

export async function apiRequest(token, path, { method = 'GET', body } = {}) {
  const res = await fetch(API + path, {
    method,
    headers: {
      'X-Omni-Token': token,
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }
  if (!res.ok) {
    const error = new Error(data?.error || text || `Error HTTP ${res.status}`);
    error.status = res.status;
    throw error;
  }
  return data;
}

export async function streamRunEvents(token, runId, { onEvent, onError, signal }) {
  const res = await fetch(`${API}/api/runs/${runId}/events`, {
    method: 'GET',
    headers: { 'X-Omni-Token': token },
    signal,
  });
  if (!res.ok || !res.body) {
    const text = await res.text().catch(() => '');
    throw new Error(text || `No se pudo abrir SSE (HTTP ${res.status})`);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const chunks = buffer.split('\n\n');
      buffer = chunks.pop() ?? '';
      for (const chunk of chunks) {
        for (const line of chunk.split('\n')) {
          if (!line.startsWith('data:')) continue;
          const raw = line.slice(5).trim();
          if (!raw) continue;
          try {
            onEvent(JSON.parse(raw));
          } catch {
            // Ignore malformed SSE chunk
          }
        }
      }
    }
  } catch (err) {
    if (err?.name !== 'AbortError' && onError) onError(err);
  }
}
