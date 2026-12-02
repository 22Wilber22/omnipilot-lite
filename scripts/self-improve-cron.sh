#!/bin/bash
# Corrida programada del bucle de auto-mejora (cron local).
# Solo escribe reportes: nunca hace commit, push ni merge.
set -u
export PATH="/usr/local/bin:/Users/wilbergrande/.local/bin:/usr/bin:/bin"
REPO="/Users/wilbergrande/Downloads/omnipilot-lite"
LOG="$REPO/reports/self-improve/cron.log"
TASKS="$REPO/docs/self-improve/tareas-multiarchivo.json"
API="${OMNI_API_URL:-http://127.0.0.1:4317}"

mkdir -p "$REPO/reports/self-improve"
stamp() { date '+%Y-%m-%d %H:%M:%S'; }

cd "$REPO" || exit 1

# El servidor debe estar arriba. Cualquier respuesta HTTP cuenta (401 sin token = servidor activo).
code=$(curl -s -m 5 -o /dev/null -w "%{http_code}" "$API/api/health")
if [ "$code" = "000" ]; then
  echo "$(stamp) omitido: servidor local $API no responde" >> "$LOG"
  exit 0
fi

echo "$(stamp) inicio corrida programada" >> "$LOG"
node scripts/self-improve.mjs --tasks "$TASKS" --max-attempts 2 >> "$LOG" 2>&1
echo "$(stamp) fin corrida programada (código $?)" >> "$LOG"
