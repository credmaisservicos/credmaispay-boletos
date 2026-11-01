#!/bin/sh
# Tests against production from the VPS. Smoke (read-only) always; "full" also runs the end-to-end
# regression with QA stores/users (loja-teste-qa-*, qa-*@example.com) and removes them afterwards.
#   sh /opt/crediario-boletos/src/deploy/run-tests.sh [full]
set -u
SRC=/opt/crediario-boletos/src
APP=crediario-boletos-app
DB=crediario_supabase-db-1
# Wait for the new container to answer (max ~60 s).
i=0; until docker exec "$APP" node -e "fetch('http://127.0.0.1:3000/entrar').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))" 2>/dev/null; do i=$((i+1)); [ "$i" -ge 30 ] && break; sleep 2; done
echo "== smoke"; docker exec -i "$APP" node --input-type=module - < "$SRC/tests/smoke.mjs"; rc=$?
if [ "${1:-}" = "full" ]; then
  for f in "$SRC"/tests/e2e/[0-9][0-9]-*.mjs; do
    echo "== $(basename "$f")"; out=$(docker exec -i "$APP" node --input-type=module - < "$f"); echo "$out" | grep -v '^OK'
    echo "$out" | tail -1 | grep -qE '^([0-9]+)/\1 ok$' || rc=1
  done
  docker exec -i "$APP" node --input-type=module - < "$SRC/tests/e2e/cleanup-storage.mjs" >/dev/null
  docker exec -i "$DB" psql -U postgres -qtA -v ON_ERROR_STOP=1 --single-transaction < "$SRC/tests/e2e/cleanup.sql" >/dev/null && echo "dados de teste removidos"
fi
[ "$rc" -eq 0 ] && echo "TESTES OK" || echo "TESTES COM FALHA"
exit "$rc"
