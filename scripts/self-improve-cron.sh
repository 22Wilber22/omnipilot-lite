#!/bin/bash
# Corrida programada del bucle de auto-mejora (cron local).
# Solo escribe reportes: nunca hace commit, push ni merge.
set -u
export PATH="/usr/local/bin:/Users/usuario/.local/bin:/usr/bin:/bin"
REPO="/Users/usuario/Downloads/omnipilot-lite"
LOG="$REPO/reports/self-improve/cron.log"
TASKS="$REPO/docs/self-improve/tareas-multiarchivo.json"
API="${OMNI_API_URL:-http://127.0.0.1:4317}"
LOCK="$REPO/reports/self-improve/.cron.lock"

mkdir -p "$REPO/reports/self-improve"
stamp() { date '+%Y-%m-%d %H:%M:%S'; }

cd "$REPO" || exit 1

# Una sola corrida a la vez: si la anterior sigue activa, esta se omite.
# Un lock de más de 12 horas viene de una corrida interrumpida (SIGKILL, reinicio): se libera.
if [ -d "$LOCK" ] && [ -n "$(find "$LOCK" -maxdepth 0 -mmin +720 2>/dev/null)" ]; then
  rmdir "$LOCK" 2>/dev/null
  echo "$(stamp) lock vencido liberado" >> "$LOG"
fi
if ! mkdir "$LOCK" 2>/dev/null; then
  echo "$(stamp) omitido: la corrida anterior sigue activa (lock)" >> "$LOG"
  exit 0
fi
trap 'rmdir "$LOCK" 2>/dev/null' EXIT

# El servidor debe estar arriba. Cualquier respuesta HTTP cuenta (401 sin token = servidor activo).
code=$(curl -s -m 5 -o /dev/null -w "%{http_code}" "$API/api/health")
if [ "$code" = "000" ]; then
  echo "$(stamp) omitido: servidor local $API no responde" >> "$LOG"
  exit 0
fi

echo "$(stamp) inicio corrida programada" >> "$LOG"
node scripts/self-improve.mjs --tasks "$TASKS" --max-attempts 2 >> "$LOG" 2>&1
rc=$?
echo "$(stamp) fin corrida programada (código $rc)" >> "$LOG"
exit "$rc"
