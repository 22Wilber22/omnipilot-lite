# Comparación de enrutamiento con otras herramientas

Fuentes revisadas (búsqueda web, noviembre 2026). Los artículos de comparación de proveedores son de parte interesada; se usaron solo para ubicar herramientas, y el detalle se tomó de documentación oficial cuando fue posible.

## Herramientas

| Herramienta | Cómo enruta | Qué tomar para OmniPilot |
|---|---|---|
| [Aider, modo architect](https://aider.chat/2024/09/26/architect.html) y [docs de modos](https://aider.chat/docs/usage/modes.html) | Un modelo arquitecto propone el cambio y un modelo editor lo convierte en ediciones de archivo. Se configura con `--architect` y `--editor-model`. | Separar planificación y edición con modelos distintos ya lo hacemos. Falta un formato de edición explícito por agente. |
| [Roo Code, modo Orchestrator](https://docs.roocode.com/community/custom-modes/orchestrator) y [Boomerang tasks](https://docs.roocode.com/features/boomerang-tasks) | Un orquestador delega subtareas a modos, cada uno con sus instrucciones en `.roo/rules-{modo}/` y un campo `whenToUse`. Las subtareas piden aprobación salvo `alwaysAllowSubtasks`. | Instrucciones por rol (como `AGENTS.md` y skills) y una aprobación explícita antes de cada subtarea. |
| [LiteLLM router](https://docs.litellm.ai/docs/router/learn/strategies) y [fiabilidad](https://docs.litellm.ai/docs/router/learn/reliability) | Estrategias de selección (`simple-shuffle` por defecto, por uso o por latencia), reintentos y cadena de respaldo (`max_fallbacks` = 5). | Cadena de respaldo por rol: si un agente no está disponible, pasar al siguiente. Hoy solo el chat tiene respaldo. |
| [Auto-routers tipo OpenRouter Auto, Not Diamond, RouteLLM](https://www.getmaxim.ai/articles/top-5-auto-routing-tools-for-llm-apps-in-2026/) | Un clasificador elige el modelo por tipo de consulta. | Por ahora no: nuestro orquestador ya es un LLM que decide, y eso cuesta tokens. Un clasificador barato podría reducir el costo del plan. Pendiente de evaluar. |
| [AutoDev (PyPI)](https://pypi.org/project/ai-autodev/0.31.0/) | Compuertas de QA antes de marcar un diff como probado: sintaxis, lint, build, pruebas y escaneo de secretos. Registro encadenado con SHA-256. Ningún modelo evalúa su propia salida. | Escaneo de secretos en la compuerta, registro con hash para la evidencia y revisor distinto del escritor. |
| [Agyn (arXiv, feb 2026)](https://arxiv.org/pdf/2602.01465) | Roles con modelos especializados en código para implementar. Reporta 7.4% más resolución que el baseline en SWE-bench 500. | Confirma el reparto por rol. Es un resultado de paper, no lo verificamos. |
| [TheBotCompany (arXiv, mar 2026)](https://arxiv.org/pdf/2603.25928) | Ciclo estrategia, ejecución y verificación con supervisión humana asíncrona. | Una fase de verificación explícita y revisión humana como compuerta. |

## Qué cambiar en OmniPilot (por prioridad)

1. **Cadena de respaldo por rol.** Si el agente elegido no responde, pasar al siguiente (estilo LiteLLM). Hoy el ejecutor falla directo.
2. **Reviewer distinto del escritor.** Si el paso de revisión usa el mismo agente que implementó, el resultado vale menos (AutoDev).
3. **Escaneo de secretos en la compuerta de auto-mejora** (AutoDev).
4. **Registro con hash de cada decisión** del bucle, para que la evidencia no se pueda editar sin que se note.
5. **Clasificador barato para elegir plan vs. respuesta directa**, para no gastar un plan completo en preguntas simples (Auto-routers).

Ya implementado en esta rama: compuerta sin merge, reintentos con feedback, zonas protegidas (con prueba de ejecución) y token local persistente.
