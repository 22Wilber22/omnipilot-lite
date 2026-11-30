import { createApp } from './api/app.js';
import { DEFAULT_TOKEN_FILE, loadOrCreateLocalToken } from './security/localToken.js';

const token = loadOrCreateLocalToken();
const port = Number(process.env.PORT ?? 4317);
const app = createApp({ token, port });

app.listen(port, '127.0.0.1', () => {
  console.log(`OmniPilot API http://127.0.0.1:${port}`);
  console.log(`TOKEN LOCAL guardado en ${DEFAULT_TOKEN_FILE} (permisos 0600). Léelo con: cat ${DEFAULT_TOKEN_FILE}`);
  console.log('Modos disponibles: demo (simulado) y codex (ejecución local con Codex CLI).');
});
