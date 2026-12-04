# Precios y modelos de referencia

Fecha de corte del reporte: 28/11/2026. Precios de API en USD por millón de tokens (entrada / salida).

> **Estado: no verificado.** Este documento se pegó en el chat a partir de un reporte. Parte de las fuentes son secundarias. Antes de usar cualquiera de estas cifras para calcular costos en OmniPilot, confirma cada precio en la página oficial del proveedor y actualiza la fecha.

## Claude (Anthropic)

- **Fable 5.2** (`claude-fable-5-2`): $8 / $40. Caché $0.20. Batch $4 / $20. Modo rápido $16 / $80. Para agentes largos y tareas difíciles.
- **Opus 5.5** (`claude-opus-5-5`): $4 / $20. Contexto de 1M, hasta 128K de salida.
- **Sonnet 5.5** (`claude-sonnet-5-5`): $2 / $10. Caché $0.10. Uso diario equilibrado.
- **Haiku 5.5** (`claude-haiku-5-5`): $0.10 / $0.50 hasta 100K de prompt; por encima, $0.50 / $2.50. Clasificación, extracción y tareas de alto volumen.
- **Mythos 5.2**: mismo precio que Fable, solo para organizaciones verificadas.

## Codex / OpenAI

- **GPT-6.2 Astra** (`gpt-6.2-astra`): $8 / $40. Caché $0.40. Tope de OpenAI.
- **GPT-6.2 Sol** (`gpt-6.2-sol`): $2 / $10. Caché $0.10. Código del día a día.
- **GPT-6 Luna**: $0.10 / $0.50. El más barato.
- Se elige en la CLI con `codex --model gpt-6.2-sol` o con `model = "gpt-6.2-sol"` en la configuración.
- Límites en Plus: 6–50 mensajes cada 5 horas con Astra; 17–180 con Sol.

## Gemini 4 (Google / Antigravity)

- **Carbon** (`gemini-4-carbon`): tareas más duras y de horizonte largo. $2 / $10 en promoción hasta el 30/11; desde el 01/12, $4 / $20.
- **Neon** (`gemini-4-neon`): $3 / $15. Texto, imagen, audio y video; contexto de 1M. Con razonamiento por defecto cuesta 32% menos por tarea que Carbon. Los tokens de razonamiento se cobran como salida.
- **Hydrogen**: rápido, tareas diarias. Entrada $1.50. Neon cuesta el doble.
- **Argon**: $2 / $10 hasta el 30/11; desde el 01/12, $4 / $20.
- Antigravity: su orquestador usa Neon para planear y Hydrogen para ediciones rutinarias, actualizaciones de paquetes y pruebas.

## Comparación rápida

| Nivel | Claude | OpenAI | Gemini |
|---|---|---|---|
| Tope | Fable 5.2 $8/$40 | GPT-6.2 Astra $8/$40 | Carbon $4/$20 (desde 01/12) |
| Medio-alto | Opus 5.5 $4/$20 | — | Neon $3/$15 |
| Diario | Sonnet 5.5 $2/$10 | GPT-6.2 Sol $2/$10 | Hydrogen (entrada $1.50) |
| Barato | Haiku 5.5 $0.10/$0.50 | Luna $0.10/$0.50 | — |

El precio por token no dice todo: el costo final depende de cuántos tokens gasta cada modelo en la tarea. Un modelo más caro por token puede salir más barato por tarea.

## Pendiente de verificar

- Precio de salida de Hydrogen.
- Modelos Gemini 3.x Flash.
- Benchmarks: son los que reporta cada fabricante, no medidos por nosotros.

## Fuentes citadas en el reporte (secundarias)

- Claude Fable 5.2 y Mythos 5.2: buildmvpfast.com, ayautomate.com
- Opus 5.5: letsdatascience.com
- Haiku 5.5: techenclave.com
- Lineup Claude 5.5: tech-insider.org
- GPT-6.2 Astra/Sol: requesty.ai, aicatchup.com, smartscope.blog
- Gemini 4 Neon: 9to5google.com, mer.vin
- Precios de la API de Gemini: ai.google.dev/gemini-api/docs/pricing
- Neon en Antigravity: antigravity.google/blog

## Cómo mantener este documento

1. Antes de cambiar una tarifa en Ajustes, verifica el precio en la página oficial.
2. Cambia la fecha de corte y la columna "Estado".
3. Si cambia un modelo disponible, actualiza también la lista de modelos del orquestador.
