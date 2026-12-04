# Instrucciones compartidas — OmniPilot Lite

Este archivo lo leen todos los agentes (Claude, Codex y Antigravity). Es la única fuente de reglas comunes.

## Respuestas
- Breve: sin preámbulos, sin resúmenes repetidos, sin frases de cortesía.
- Datos exactos: rutas, números, nombres de archivo y mensajes de error tal cual.
- Si no sabes algo, dilo. No inventes resultados de pasos que no ejecutaste.

## Cómo trabajar
- Cambia solo lo que la tarea pide. Sin refactors ni cambios de estilo fuera de alcance.
- No ejecutes comandos que no estén en tu tarea. No instales dependencias sin pedirlo.
- Si una tarea es de solo lectura, no modifiques archivos.
- No cambies la copia de trabajo fuera de la ruta que te indicaron.

## Zonas protegidas (no tocar sin aprobación explícita)
- Token de acceso local y su manejo.
- Lista de scripts permitidos del verificador y su ejecutor.
- Reglas de seguridad, permisos y aislamiento de procesos.
- Archivos de configuración de presupuesto y de proveedores.

## Verificación
- Pruebas: `npm test` (servidor y web).
- Build: `npm run build`.
- Cada cambio se prueba con `npm test` y `npm run build`, y si toca la interfaz, también en el navegador (flujo real, con el servidor reiniciado con el código nuevo). Sin esas pruebas no se reporta como terminado.
- Antes de reportar terminado: `git diff --check` sin errores.

## Datos sensibles
- Nunca imprimas, copies ni guardes tokens, claves o credenciales.
- No incluyas datos personales en mensajes o archivos de evidencia.
