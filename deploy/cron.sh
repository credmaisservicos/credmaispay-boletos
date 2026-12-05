#!/bin/bash
# Calls the app cron endpoints from inside its container (every minute). Logs only failures.
set -u
umask 077
ENVF=/opt/crediario-boletos/app.env
LOCK_DIR=/opt/crediario-boletos/cron-locks
PAUSE=/opt/crediario-boletos/cron-paused
mapfile -t app_containers < <(docker ps --filter 'label=coolify.serviceUuid=vdyr7lx96nydsyuou9mep4tl' --filter 'label=coolify.service.subName=app' --format '{{.Names}}')
healthy_containers=()
for container in "${app_containers[@]}"; do
  [ "$(docker inspect --format '{{.State.Health.Status}}' "$container" 2>/dev/null)" = healthy ] && healthy_containers+=("$container")
done
APP_CONTAINER=''
[ "${#healthy_containers[@]}" -ne 1 ] || APP_CONTAINER=${healthy_containers[0]}
[ ! -f "$PAUSE" ] || exit 0
mkdir -p "$LOCK_DIR" || exit 1
exec 8>"$LOCK_DIR/.dispatch.lock"
flock -s -n 8 || exit 0
[ ! -f "$PAUSE" ] || exit 0
if [ -z "$APP_CONTAINER" ]; then
  echo "$(date -Is) Coolify app container is unavailable" >> /var/log/crediario-cron.log
  exit 1
fi

call() (
  # $1 = path, $2 = body (optional)
  exec 9>"$LOCK_DIR/${1##*/}.lock"
  flock -n 9 || exit 0
  out=$(timeout --kill-after=5s 210s docker exec -e B="${2:-}" "$APP_CONTAINER" sh -c "wget -qO- --header=\"Authorization: Bearer \$CRON_SECRET\" --post-data=\"\$B\" http://127.0.0.1:3000$1" 2>&1)
  status=$?
  [ "$status" -eq 0 ] && return 0
  case "$status" in 124|137) out="timeout after 210s: $out" ;; esac
  echo "$(date -Is) $1 failed (status $status): $(echo "$out" | tail -c 300)" >> /var/log/crediario-cron.log
)

call /api/cron/notificacoes &
call /api/cron/resumos &
call /api/cron/importacoes &
grep -qx "STORE_WEBHOOKS_ENABLED=true" "$ENVF" && call /api/cron/webhooks-lojas &
# AI opinion on new applications (and automatic approval of easy cases) with the selected provider only.
MODEL=$(grep -E "^AI_REVIEW_MODEL=" "$ENVF" | cut -d= -f2-)
case "$MODEL" in
  gpt-*) grep -qE "^OPENAI_API_KEY=.+" "$ENVF" && call /api/cron/analise-ia & ;;
  claude-*) grep -qE "^ANTHROPIC_API_KEY=.+" "$ENVF" && call /api/cron/analise-ia & ;;
esac
# Pending credit-bureau consultations and the daily catalog prices only once the ecredpro key is configured.
grep -qE "^ECREDPRO_API_KEY=.+" "$ENVF" && call /api/cron/bureau &
# Payouts use only Asaas and remain disabled until explicitly activated.
grep -qx "ASAAS_ENABLED=true" "$ENVF" && call /api/cron/repasses &
# Boletos of the whole carnet of concluded sales, and cancellation of the ones no longer owed (idempotent).
grep -qx "ASAAS_ENABLED=true" "$ENVF" && call /api/cron/boletos &
# Drain events already queued even if new receipts have been switched back to synchronous processing.
grep -qx "ASAAS_ENABLED=true" "$ENVF" && call /api/cron/asaas-webhooks &
# Pix Automático installment instructions (idempotent), once an hour.
[ "$(date +%M)" = "05" ] && grep -qx "ASAAS_ENABLED=true" "$ENVF" && call /api/cron/pix-automatico &
# Health check every 10 minutes, carrying the status line of the daily backup.
if [ "$(date +%M | cut -c2)" = "0" ]; then
  call /api/cron/retencao &
  call /api/cron/saude "$(head -c 200 /opt/crediario-boletos/backup-status 2>/dev/null || true)" &
fi
wait
