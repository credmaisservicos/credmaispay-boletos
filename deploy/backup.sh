#!/bin/sh
# Daily backup of the crediario Supabase database only (container crediario_supabase-db-1).
# Keeps 14 daily dumps. On Sundays it restores the latest dump into a scratch database in the same
# container, checks the main tables and drops it. Writes a status line read by /api/cron/saude.
set -eu
DB=crediario_supabase-db-1
DIR=/root/crediario-backups/diario
STATUS=/opt/crediario-boletos/backup-status
mkdir -p "$DIR"
chmod 700 "$DIR"
ts=$(date +%Y%m%d-%H%M%S)
file="$DIR/crediario-$ts.dump"

fail() { echo "error $(date -u +%Y-%m-%dT%H:%M:%SZ) $1" > "$STATUS"; echo "backup: $1" >&2; exit 1; }

docker exec "$DB" pg_dump -U postgres -d postgres -Fc -Z 6 > "$file.tmp" || fail dump
[ -s "$file.tmp" ] || fail empty
mv "$file.tmp" "$file"
chmod 600 "$file"
# Retention: 14 days.
find "$DIR" -name 'crediario-*.dump' -mtime +14 -delete

restore="skipped"
if [ "$(date +%u)" = "7" ] || [ "${FORCE_RESTORE:-}" = "1" ]; then
  scratch=restore_check
  docker exec -e PGOPTIONS="-c client_min_messages=warning" "$DB" psql -U postgres -d postgres -qc "drop database if exists $scratch" >/dev/null
  docker exec "$DB" psql -U postgres -d postgres -qc "create database $scratch" >/dev/null
  # Roles/extensions already exist in the cluster; ownership errors are expected and ignored.
  docker exec -i "$DB" pg_restore -U postgres -d "$scratch" --no-owner --no-privileges --schema=public < "$file" >/dev/null 2>&1 || true
  count=$(docker exec "$DB" psql -U postgres -d "$scratch" -tAc "select count(*) from information_schema.tables where table_schema = 'public' and table_name in ('stores','customers','applications','sales','installments','store_payouts','store_fees')" || echo 0)
  docker exec -e PGOPTIONS="-c client_min_messages=warning" "$DB" psql -U postgres -d postgres -qc "drop database if exists $scratch" >/dev/null
  [ "$count" = "7" ] || fail "restore_check_$count"
  restore="ok"
fi

size=$(wc -c < "$file")
echo "ok $(date -u +%Y-%m-%dT%H:%M:%SZ) size=$size restore=$restore" > "$STATUS"
