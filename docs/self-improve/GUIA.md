# Guía de auto-mejora

Guarda las tareas en `docs/self-improve/*.json` como un arreglo. Cada tarea necesita `id`, `goal` y `acceptance`:

```json
[
  {
    "id": "ajuste-breve",
    "goal": "Describe el cambio mínimo, los archivos permitidos y cómo comprobarlo.",
    "acceptance": "build"
  }
]
```

`id` solo admite letras, números, `-` y `_` (máximo 40 caracteres). `acceptance` puede ser `test`, `test:unit`, `test:integration`, `lint`, `check` o `build`. Si añades un `plan`, el texto `task` de cada paso debe tener como máximo 600 caracteres.

Ejecuta:

```sh
node scripts/self-improve.mjs --tasks docs/self-improve/tareas-ejemplo.json [--max-attempts 2] [--dry-run]
```

`--dry-run` no crea ni ejecuta el run; muestra la tarea prevista. `--max-attempts` limita los intentos totales, incluido el primero (2 por defecto: como máximo un reintento).

La compuerta de `scripts/self-improve.mjs` y `server/src/selfimprove/gate.js` trabaja sobre una copia: obtiene el parche, lo aplica a una copia limpia y allí ejecuta pruebas y `build`. La tarea de ejemplo incluye un paso de revisión; un plan personalizado sin paso `role: "review"` se acepta sin revisión. La revisión exige que la primera línea sea `VEREDICTO: APROBADO` o `VEREDICTO: CORREGIR`; este último requiere una línea `DEFECTO: ...`. Rechaza zonas protegidas, posibles secretos, más de cinco archivos o comprobaciones fallidas. Su máximo resultado es `ready_for_review`: nunca hace merge a `main`.

Los reportes quedan en `reports/self-improve/report-*.json` y los parches en `reports/self-improve/*.diff`. El registro encadenado está en `reports/self-improve/ledger.jsonl`.

Límites conocidos: el revisor puede equivocarse y cada corrida consume tokens; revisa siempre el diff antes de hacer un merge manual.
