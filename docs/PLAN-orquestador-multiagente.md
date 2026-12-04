# Plan: orquestador multiagente con chat (OmniPilot Lite)

Fecha límite: 10 de diciembre de 2026.
Documento para ejecutar con Gemini (Antigravity). Léelo completo antes de tocar código.

---

## 1. Objetivo

Que el usuario escriba una tarea en un chat normal y:

1. El orquestador (IA elegida en Ajustes) la divide en mini tareas.
2. Cada mini tarea se asigna a un agente según su rol, y el orquestador elige el modelo de cada agente.
3. El usuario ve el plan (agentes, modelos, dependencias) y lo **aprueba o lo edita**.
4. Los agentes ejecutan los pasos en orden. La salida de cada paso alimenta a los que dependen de él.
5. El resultado llega al chat, con un JSON de evidencia por paso.

Controles del usuario: la IA del orquestador y el **uso de tokens** (Bajo / Medio / Alto). Nada más.

---

## 2. Estado actual (verificado)

Ya implementado y con pruebas (134 pruebas pasan, build de web OK):

- Selector de IA del orquestador (Automático, Antigravity, Codex) — ya existía.
- Nivel de tokens Bajo/Medio/Alto en Ajustes → `settingsStore.tokenLevel`.
  - Bajo: 90 palabras, máx. 3 pasos, esfuerzo bajo.
  - Medio: 180 palabras, máx. 5 pasos, esfuerzo bajo.
  - Alto: 320 palabras, máx. 8 pasos, esfuerzo predeterminado del proveedor.
  - Definido en `server/src/orchestrator/chatOrchestrator.js` (`TOKEN_LEVELS`).
- El orquestador recibe el proyecto seleccionado y ya no responde "Selecciona proyecto" cuando hay uno.
- El orquestador devuelve JSON con `plan` (pasos, agente, rol, dependencias, modelo, prueba de aceptación).
  - Validación en `validatePlan()`: roles fijos, dependencias hacia pasos anteriores, scripts permitidos, límite de pasos por nivel, modelo solo si está en la lista detectada.
  - Un plan inválido se descarta; la respuesta de texto se conserva.
- El plan se guarda en el mensaje (`messageSchema.plan`) y se muestra como tarjeta (`web/src/components/PlanCard.jsx`).
- Lista de modelos de Antigravity en caché 10 min (`detectAvailableModels()` en `server/src/api/app.js`).
- Esfuerzo: nivel Alto usa el esfuerzo predeterminado; los demás, esfuerzo bajo.

### Lo que NO funciona todavía

- **La ejecución ignora el plan.** "Convertir en tarea" lanza el flujo antiguo (`mode: codex`, secuencia fija implement → review → verify → fix). Los pasos del plan no se ejecutan.
- Run de referencia: `9db435c9-bb12-4a2e-b8b6-aad115f6826e` (fallido). Resultados:
  - `implement` (Codex) respondió con texto pero **no modificó archivos** (`archivosModificados: []`) y aun así marcó "ok".
  - `review` (Antigravity) devolvió "Sin salida".
  - `verify` falló: `Unexpected call to process.send()` dentro de Vitest/tinypool en la copia temporal. Preflight y prueba base sí pasaron.
  - Hubo un reintento de corrección y el run terminó como `failed`.
- **Latencia:** el chat lanza un proceso de CLI por mensaje. `agy` directo respondió "OK" en ~4.9 s; en la app, 8–16 s por respuesta, con intentos que superaron 30 s.
- **El modelo elegido por paso no se aplica** en ningún lado, porque aún no hay ejecutor. La UI ya lo aclara.
- **Endpoint de eventos** (`/api/runs/:id/events`) es SSE y no cierra: no usarlo con `curl` sin `--max-time`.

---

## 3. Reglas que no se negocian

- Todo el trabajo de agentes corre en la **copia temporal** `workspaces/<uuid>/project`. El proyecto original nunca se modifica durante la ejecución.
- **Aprobación humana antes de ejecutar.** Ningún agente escribe nada hasta que el usuario pulsa "Aprobar y ejecutar".
- Solo scripts de la allowlist: `test`, `test:unit`, `test:integration`, `lint`, `check`, `build`. Nunca comandos libres.
- Sin `shell: true`. Usar `spawn` con argumentos separados.
- Autenticación por header `X-Omni-Token`. Nunca el token en URL ni en disco. No imprimirlo en respuestas.
- Respuestas del orquestador en texto plano, sin Markdown (`sanitizePlainReply`).
- Interfaz en español.
- Cambios pequeños, con prueba antes del cambio. No bajar de 134 pruebas pasando.
- No hacer commit sin que el usuario lo pida.
- Los modelos y el texto de los agentes son **datos no confiables**: se renderizan como texto, nunca como HTML ni se ejecutan.

---

## 4. Decisiones de diseño ya tomadas

- **Roles fijos:** `plan` y `review` → Antigravity (solo lectura); `implement` y `fix` → Codex (escritura en copia); `verify` → verificador local (solo script de aceptación).
- **Los agentes no se hablan entre sí.** Cada paso recibe la salida de sus `depends_on` a través del ejecutor. Eso queda registrado en el JSON del paso.
- **Modelo por paso:** lo propone el orquestador desde la lista detectada. Si no hay coincidencia, `null` = predeterminado del proveedor.
- **Plan antes de ejecutar:** siempre se muestra al usuario. El usuario puede aprobarlo o editarlo.

---

## 5. Fases de trabajo

### Fase 1 — Ejecutor del plan (prioridad máxima)

Archivos: `server/src/orchestrator/planExecutor.js` (nuevo) y conexión en `server/src/api/app.js` (flujo convertir en tarea / aprobar y ejecutar).

Tareas:
1. Al aprobar, guardar el plan en el run (`run.plan`). Dejar de usar el flujo fijo cuando hay plan.
2. Ordenar los pasos por `depends_on` (orden topológico). Rechazar ciclos.
3. Por paso:
   - Construir el prompt con `task`, `inputs` y la salida resumida de cada dependencia (truncada y sanitizada).
   - Llamar al agente con `model` (si no es `null`) y con el permiso de su rol: `plan`/`review` en solo lectura; `implement`/`fix` en copia.
4. Pasos `implement`/`fix`: al terminar, calcular el diff de la copia. **Sin cambios = paso fallido** (`sin_cambios`), nunca "ok".
5. Paso `verify`: ejecutar solo `plan.acceptance` con la allowlist. Reintento único solo para el fallo transitorio conocido de Vitest/tinypool.
6. Cortar al primer fallo y registrar por qué.
7. Guardar un JSON por paso: `runs/<id>/steps/<stepId>.json` con `id`, `agent`, `role`, `model`, `dependsOn`, `inputSummary`, `status`, `startedAt`, `endedAt`, `summary`, `files`, `diffPath`, `error`.
8. Emitir eventos SSE por paso (ya existe el canal `/events`).

Criterios de aceptación (con conectores falsos):
- Plan de 3 pasos → 3 JSON y eventos en orden.
- La salida de s1 aparece en el prompt de s2 (verificar el prompt capturado).
- Paso `implement` sin diff → fallido, no "ok".
- `verify` solo ejecuta el script aprobado de la allowlist.

### Fase 2 — Diagnóstico del fallo de Vitest en la copia

- Reproducir: entrar a `workspaces/9db435c9-bb12-4a2e-b8b6-aad115f6826e/project` y ejecutar `npm run test`.
- Error observado: `Unexpected call to process.send()` (vitest coverage / tinypool).
- Investigar `vitest.config.js` del proyecto de prueba y la forma de ejecución del verificador.
- **Decisión pendiente:** si el fallo viene de la configuración de `prueba-omnipilot`, la corrección va en ese proyecto, no en OmniPilot. Confirmar con el usuario antes de tocarlo.

### Fase 3 — Interfaz de ejecución en el chat

- En la tarjeta del plan: botones **Aprobar y ejecutar**, **Editar** y **Cancelar**.
- Editar: cambiar `task` y `model` por paso. El servidor valida otra vez con `validatePlan()`.
- Progreso en el chat: un mensaje corto por paso (agente, estado) vía SSE.
- Resultado final: resumen y enlace a la evidencia (`/api/runs/:id/evidence`).

### Fase 4 — Latencia

- Medir por etapa: arranque del CLI, prompt, respuesta, parseo.
- Opciones a probar: reducir el historial enviado (hoy 6 mensajes / 4 KB), prompt más corto para nivel Bajo, modelo rápido por defecto para chat.
- Meta: respuesta conversacional de **≤ 8 s** en nivel Bajo.

### Fase 5 — Pendientes menores

- Prueba para la caché de `detectAvailableModels()`.
- Listar modelos de Codex si el CLI lo permite (hoy siempre es predeterminado).
- Mostrar en la tarjeta el estado de cada paso ya ejecutado.

---

## 6. Orden sugerido

1. Fase 1 con pruebas (sin tocar la UI todavía).
2. Fase 2 (diagnóstico; pedir decisión al usuario si el fallo es del proyecto de prueba).
3. Fase 3.
4. Fase 4.
5. Fase 5.

Criterio de éxito para el 10 de diciembre: una tarea escrita en el chat termina con plan aprobado, pasos ejecutados en orden, diff real en la copia, pruebas de aceptación en verde y JSON por paso.

---

## 7. Decisiones abiertas (preguntar al usuario)

1. El fallo de Vitest: ¿se corrige en `prueba-omnipilot` o solo se registra como fallo del entorno?
2. Aprobación: ¿solo al inicio y al final, o aprobar cada paso que escribe archivos?
3. Edición del plan: ¿basta con cambiar `task` y `model`, o también agregar/quitar pasos?

---

## 7b. Reparto de trabajo (ronda actual)

Regla: cada quien toca solo sus archivos. Si necesitas tocar otro, avisa antes.

### Codex — corregir el verificador (prioridad 1)
Archivos: `server/src/orchestrator/planExecutor.js`, `server/test/planExecutor.test.js`.
1. En runs de plantilla, `verify` ignora `plan.acceptance` y siempre ejecuta `node --test password.test.js` (planExecutor.js:304-325). Corregir: si la plantilla no soporta el script pedido, el paso debe fallar con mensaje explícito. Nunca reportar éxito sin correr lo pedido.
2. Prueba que habría detectado el bug: acceptance `build` o `lint` en plantilla no debe marcarse como completado.
3. Pruebas de denegación: `agent_not_permitted` para antigravity y codex, no solo local-verifier.

### Codex — estabilidad de la suite (prioridad 2)
Archivos: `server/test/conversations.test.js`, `server/test/preflightAndInformativeBudget.test.js`.
- Hubo timeouts bajo carga paralela (conversations.test.js:172, preflightAndInformativeBudget.test.js:23). Corregir sin subir timeouts a ciegas: identificar la espera que depende del tiempo y hacerla determinista.
- Criterio: `npm test` completo, dos corridas seguidas, verde las dos veces.

### Gemini — interfaz del flujo (Fase 3) y revisión
Archivos: `web/src/components/PlanCard.jsx`, `web/src/components/ChatWorkspace.jsx`.
1. Botones en la tarjeta del plan: Aprobar y ejecutar, Editar, Cancelar. Editar cambia `task` y `model` por paso; el servidor valida otra vez con `validatePlan()`.
2. Progreso por paso en el chat, vía el canal de eventos existente.
3. Revisión de solo lectura del trabajo de Codex cuando termine: diff de planExecutor.js y de sus pruebas. Reportar hallazgos con archivo:línea y estado CONFIRMADO o PLAUSIBLE. No editar esos archivos.

### Gemini — latencia (Fase 4)
Archivo nuevo: `docs/LATENCIA.md` (no editar código de servidor en esta ronda).
- Medir por etapa una respuesta de chat con cada proveedor (antigravity, codex, claude): arranque, prompt, respuesta, parseo.
- Reportar tiempos p50 y p90 de 5 corridas por proveedor y nivel de tokens bajo.
- Proponer, sin implementar, los cambios que más reduzcan tiempo. Meta: ≤ 8 s en nivel bajo.

### Claude — lógica del orquestador
Archivos: `server/src/orchestrator/chatOrchestrator.js`, `server/src/connectors/claudeConnector.js`, `server/test/claudeConnector.test.js`, `server/test/chatPlanOrchestrator.test.js`.
- Quitar del prompt la sugerencia de comandos en el texto de la respuesta (el plan define la prueba, no el texto).
- Mantener el proveedor Claude y sus pruebas.

### Pendiente de decisión humana (tú)
1. Comandos permitidos para plantilla: ¿solo `test`, o se agrega un script real a la plantilla?
2. Aprobación: ¿por paso o solo al inicio y al final?
3. Edición del plan: ¿solo `task` y `model`, o también agregar y quitar pasos?

### Criterio para cerrar la ronda
- `npm test` completo verde en dos corridas seguidas.
- Verificador: ninguna aceptación distinta de la pedida puede reportar éxito.
- Revisión de Gemini sobre el diff de Codex sin hallazgos CONFIRMADOS abiertos.
- `docs/LATENCIA.md` con medidas reales.

---

## 8. Archivos clave

- `server/src/orchestrator/chatOrchestrator.js` — prompt, esquema del plan, niveles de tokens, parseo.
- `server/src/api/app.js` — rutas de chat, caché de modelos, conversión y aprobación de runs.
- `server/src/memory/conversationStore.js` — mensajes con `plan`.
- `server/src/memory/settingsStore.js` — `tokenLevel` y demás ajustes.
- `server/src/connectors/antigravityConnector.js` — CLI `agy` (modo `plan`, `--sandbox`, JSON).
- `server/test/chatPlanOrchestrator.test.js` — pruebas del plan y de los niveles.
- `web/src/components/PlanCard.jsx` — tarjeta del plan.
- `web/src/components/SettingsDrawer.jsx` — selector "Uso de tokens".
- `web/src/components/ChatWorkspace.jsx` — render de mensajes y tarjeta.

---

## 9. Comandos

```bash
npm install
npm test          # 134 pruebas, debe pasar todo
npm run build     # bundle de web
npm run dev       # API 127.0.0.1:4317, web 127.0.0.1:5173
```

El token local lo imprime el servidor al arrancar. Cambia en cada reinicio. No compartirlo.
