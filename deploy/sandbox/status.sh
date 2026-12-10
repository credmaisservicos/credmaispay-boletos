#!/usr/bin/env bash
set -euo pipefail
test "$(hostname)" = srv2261658
test -f /opt/credmais-sandbox/SANDBOX
free -m
df -h /
ss -lnt
docker ps --format '{{.Names}}: {{.Status}} {{.Ports}}'
if pg_isready -h 127.0.0.1 -p 54329 >/dev/null; then
  psql -h 127.0.0.1 -p 54329 -U postgres -d postgres -X -c "select pid,state,wait_event_type,wait_event,now()-query_start as duration,left(query,160) as query from pg_stat_activity where datname='postgres' and state<>'idle';"
fi
