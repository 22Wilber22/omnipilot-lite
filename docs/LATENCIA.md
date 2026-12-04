# Latencia del Orquestador de Chat (Fase 4)

Medición real de extremo a extremo para una respuesta de chat con generación de plan en nivel de tokens **bajo** (`tokenLevel: 'low'`, máximo 90 palabras y 3 pasos).

## Entorno y metodología

- **Fecha:** 2026-11-27
- **Runtime:** Node.js v20.17.0 (macOS)
- **Script reproducible:** `docs/latencia-bench.mjs` (`node docs/latencia-bench.mjs > docs/latencia-resultados.json`)
- **Datos crudos (JSON):** `docs/latencia-resultados.json`
- **CLIs medidos:**
  - `antigravity`: `agy 1.5.18` (`--mode plan --effort low --sandbox --output-format json`)
  - `codex`: `codex-cli 0.172.0` (`exec --sandbox read-only --ephemeral --json`)
  - `claude`: `Claude Code 2.1.332` (`-p --output-format json --tools "" --no-session-persistence`)
- **Corridas:** 5 corridas consecutivas por proveedor (15/15 completadas con `ok: true` y plan JSON válido).
- **Etapas medidas:**
  1. **Arranque:** verificación de disponibilidad del CLI (`isAvailable()` / `--version`).
  2. **Prompt:** construcción de contexto acotado (`buildBoundedChatContext`) + ensamblaje del prompt.
  3. **Respuesta:** invocación del conector real (`connector.run(...)`, incluye arranque del subproceso CLI + inferencia del modelo).
  4. **Parseo:** extracción JSON + validación con `orchestratorReplySchema` y `validatePlan(..., { maxSteps: 3 })`.

## Resumen p50 y p90 (nivel de tokens bajo)

| Proveedor | Éxito | p50 Arranque | p50 Prompt | p50 Respuesta | p50 Parseo | **p50 Total** | **p90 Total** | Meta ≤ 8 s |
|---|---:|---:|---:|---:|---:|---:|---:|---|
| **claude** | 5/5 | 59.7 ms | 0.03 ms | 8,598.2 ms | 0.22 ms | **8.64 s** | **9.22 s** | Cerca (+0.64 s) |
| **codex** | 5/5 | 35.9 ms | 0.04 ms | 13,146.0 ms | 0.26 ms | **13.18 s** | **15.94 s** | Fuera (+5.18 s) |
| **antigravity** | 5/5 | 216.5 ms | 0.04 ms | 13,536.9 ms | 0.62 ms | **13.75 s** | **17.01 s** | Fuera (+5.75 s) |

### Detalle de las 5 corridas (ms)

#### Antigravity (`agy 1.5.18`)
| Corrida | Arranque | Prompt | Respuesta | Parseo | Total |
|---:|---:|---:|---:|---:|---:|
| 1 (en frío) | 900.7 | 0.265 | 16,110.7 | 2.241 | 17,013.9 |
| 2 | 216.5 | 0.037 | 11,874.2 | 0.631 | 12,091.4 |
| 3 | 272.2 | 0.044 | 11,421.0 | 0.319 | 11,693.5 |
| 4 | 207.5 | 0.039 | 14,194.4 | 0.430 | 14,402.3 |
| 5 | 211.8 | 0.042 | 13,536.9 | 0.622 | 13,749.4 |

#### Codex (`codex-cli 0.172.0`)
| Corrida | Arranque | Prompt | Respuesta | Parseo | Total |
|---:|---:|---:|---:|---:|---:|
| 1 | 36.0 | 0.036 | 13,223.1 | 0.260 | 13,259.4 |
| 2 | 35.9 | 0.039 | 12,593.1 | 0.257 | 12,629.2 |
| 3 | 35.4 | 0.034 | 15,904.3 | 0.237 | 15,940.0 |
| 4 | 34.9 | 0.049 | 11,986.6 | 0.380 | 12,021.9 |
| 5 | 36.0 | 0.052 | 13,146.0 | 0.212 | 13,182.2 |

#### Claude (`Claude Code 2.1.332`)
| Corrida | Arranque | Prompt | Respuesta | Parseo | Total |
|---:|---:|---:|---:|---:|---:|
| 1 | 63.2 | 0.178 | 8,204.2 | 0.221 | 8,267.8 |
| 2 | 59.7 | 0.034 | 7,851.2 | 0.199 | 7,911.1 |
| 3 | 42.6 | 0.031 | 8,598.2 | 0.210 | 8,641.1 |
| 4 | 42.2 | 0.032 | 9,177.0 | 0.272 | 9,219.5 |
| 5 | 68.5 | 0.044 | 8,792.2 | 1.076 | 8,861.8 |

---

## Diagnóstico

- **Prompt (< 0.3 ms) y parseo (< 2.3 ms)** son despreciables (< 0.02% del total).
- **> 98% del tiempo está en `respuesta`** (arranque interno del CLI + carga de contexto/herramientas + inferencia del modelo).
- En la ruta real de `runOrchestratorChat` (`server/src/orchestrator/chatOrchestrator.js:287-289`), además del tiempo de la tabla, **se ejecutan 3 `isAvailable()` en serie en cada mensaje** (`antigravity`, `codex`, `claude`), lo que suma **~312 ms (p50) a ~1,005 ms (en frío)** antes siquiera de enviar el prompt.
- **Claude ya roza la meta de ≤ 8 s** (corrida #2 en 7.91 s, p50 en 8.64 s) porque `--tools ""` y `--no-session-persistence` evitan inicializar herramientas y sesión. En contraste, **Codex** y **Antigravity** arrancan con entorno de workspace/sandbox completo y modelos razonadores por defecto (~13 s).

---

## Propuestas para alcanzar ≤ 8 s en nivel bajo (sin implementar)

Ordenadas de mayor a menor impacto esperado:

1. **Seleccionar modelo rápido por defecto en nivel `low` (impacto estimado: -4 a -7 s en Antigravity y Codex, -2 a -4 s en Claude):**
   - Hoy `chatOrchestrator.js` pasa `model: saved.chatModel` (por defecto `null`), lo que deja al CLI elegir su modelo pesado/razonador por defecto.
   - En `tokenLevel: 'low'`, cuando el usuario no fijó modelo explícito, elegir automáticamente un modelo ligero/flash disponible (p. ej. `haiku` en Claude, `flash` en Antigravity, o un modelo rápido/mini en Codex con `reasoning_effort=low`). Solo esto debería bajar Claude a ~3–5 s y Antigravity/Codex por debajo de 8 s.

2. **Pasar esfuerzo bajo también a Codex y Claude en nivel `low` (impacto estimado: -2 a -4 s):**
   - Hoy `effort: 'low'` solo se propaga en `antigravityConnector.js:34` (`--effort low`). Ni `codexConnector.js` ni `claudeConnector.js` reciben ni aplican bandera de bajo esfuerzo/razonamiento mínimo cuando `tokenLevel === 'low'`.

3. **Evitar inspección de workspace cuando el chat solo conversa o planea (impacto estimado: -1 a -3 s en Antigravity y Codex):**
   - En `claudeConnector.js:14`, `--tools ""` desactiva herramientas y hace que el CLI responda directo.
   - En `codexConnector.js` y `antigravityConnector.js`, el CLI se lanza apuntando al `workspace` real del repo y puede explorar archivos o indexar contexto antes de contestar. Ejecutar el chat conversacional en un directorio temporal vacío (o con herramientas deshabilitadas cuando el CLI lo soporte) reduce latencia y ruido de tokens.

4. **Cachear `isAvailable()` con TTL y comprobar en paralelo (impacto estimado: -0.3 a -1.0 s por mensaje):**
   - `server/src/orchestrator/chatOrchestrator.js:287-289` llama `await antigravity.isAvailable()`, `await codex.isAvailable()` y `await claude.isAvailable()` secuencialmente en cada mensaje.
   - Cambiar a un caché en memoria con TTL corto (p. ej. 60–120 s, igual que `modelsCache` en `server/src/api/app.js:123`) o `Promise.all` solo para el proveedor seleccionado elimina hasta 1 s en frío.

5. **Compactar el prompt en nivel `low` y separar chat simple de generación de plan (impacto estimado: -0.5 a -1.5 s):**
   - Hoy `buildChatPrompt` (`server/src/orchestrator/chatOrchestrator.js:206-248`) envía siempre el esquema completo de `plan` (~450 tokens de instrucciones) incluso cuando `wantsPlan === false`.
   - En mensajes de chat normal (`wantsPlan === false`), omitir el esquema de `plan` y la lista de modelos reduce tokens de entrada y salida.

6. **Streaming de respuesta del orquestador hacia el chat (mejora de latencia percibida / TTFB):**
   - No reduce el tiempo total hasta completar el JSON, pero mostrar un indicador de etapa o hacer streaming del campo `reply` (o usar respuesta directa + plan estructurado) mejora la experiencia percibida en nivel `medium`/`high`.

---

## Ruta completa

Medición real de extremo a extremo sobre la ruta HTTP completa (`POST /api/conversations/:id/messages` en `http://127.0.0.1:4317`, incluyendo Express + orquestador + CLI) en nivel **Bajo** (`tokenLevel: 'low'`), sin lanzar runs ni ejecutar planes.

- **Fecha:** 2026-11-28
- **Conversación usada:** `faaeef88-cd2d-4047-9d1b-a6cb215443be` (proyecto `template`, mensajes conversacionales cortos, `intent: 'chat'`)
- **Tope de timeout por mensaje:** 30 s (0 timeouts, 0 errores, 0 runs creados)
- **Canal SSE en chat:** no aplica; `POST /api/conversations/:id/messages` responde por HTTP JSON síncrono (SSE solo existe para `GET /api/runs/:id/stream`), por lo que el tiempo medido es de `POST` hasta respuesta HTTP completa.
- **Datos crudos (JSON):** `docs/latencia-ruta-completa.json` (percentiles por método *nearest-rank*).

| Proveedor (`chatProvider`) | Mensajes | Mediana (p50) | p90 | Mínimo | Máximo | Errores | Meta ≤ 8 s |
|---|---:|---:|---:|---:|---:|---:|---|
| **`auto`** | 10 | **11,471.5 ms** (11.47 s) | **13,524.1 ms** (13.52 s) | 8,938.2 ms (8.94 s) | 14,982.4 ms (14.98 s) | 0 | Fuera (+3.47 s) |
| **`antigravity`** | 5 | **10,802.7 ms** (10.80 s) | **13,282.9 ms** (13.28 s) | 9,486.6 ms (9.49 s) | 13,282.9 ms (13.28 s) | 0 | Fuera (+2.80 s) |
| **`claude`** | 5 | **6,006.9 ms** (6.01 s) | **7,470.9 ms** (7.47 s) | 4,965.3 ms (4.97 s) | 7,470.9 ms (7.47 s) | 0 | **Cumple** (mediana y p90 ≤ 8 s) |

### Observación de la ruta completa
- Con `chatProvider = claude` en nivel `low`, **todas las respuestas (5/5) bajaron de 8 s** (4.97 s – 7.47 s), cumpliendo la meta tanto en mediana (6.01 s) como en p90 (7.47 s).
- Con `chatProvider = antigravity` (mediana 10.80 s) y `chatProvider = auto` (mediana 11.47 s, que prioriza Antigravity), la ruta completa sigue por encima de 8 s por el arranque de `agy` y el chequeo secuencial de disponibilidad.
