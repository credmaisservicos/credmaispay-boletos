#!/bin/sh
# Calls the app cron endpoints from inside its container (every minute). Logs only failures.
set -u
ENVF=/opt/crediario-boletos/app.env
S=$(grep -E "^CRON_SECRET=" "$ENVF" | cut -d= -f2-)

call() {
  # $1 = path, $2 = body (optional)
  out=$(docker exec -e S="$S" -e B="${2:-}" crediario-boletos-app sh -c "wget -qO- --header=\"Authorization: Bearer \$S\" --post-data=\"\$B\" http://127.0.0.1:3000$1" 2>&1) \
    || echo "$(date -Is) $1 falhou: $(echo "$out" | tail -c 300)" >> /var/log/crediario-cron.log
}

call /api/cron/notificacoes
# AI opinion on new applications (and automatic approval of easy cases) only once the Anthropic key is configured.
grep -qE "^ANTHROPIC_API_KEY=.+" "$ENVF" && call /api/cron/analise-ia
# Pending credit-bureau consultations and the daily catalog prices only once the ecredpro key is configured.
grep -qE "^ECREDPRO_API_KEY=.+" "$ENVF" && call /api/cron/bureau
# Payouts use only Asaas and remain disabled until explicitly activated.
grep -qx "ASAAS_ENABLED=true" "$ENVF" && call /api/cron/repasses
# Boletos of the whole carnet of concluded sales, and cancellation of the ones no longer owed (idempotent).
grep -qx "ASAAS_ENABLED=true" "$ENVF" && call /api/cron/boletos
# Pix Automático installment instructions (idempotent), once an hour.
[ "$(date +%M)" = "05" ] && grep -qx "ASAAS_ENABLED=true" "$ENVF" && call /api/cron/pix-automatico
# Health check every 10 minutes, carrying the status line of the daily backup.
if [ "$(date +%M | cut -c2)" = "0" ]; then
  call /api/cron/retencao
  call /api/cron/saude "$(head -c 200 /opt/crediario-boletos/backup-status 2>/dev/null || true)"
fi
