#!/usr/bin/env bash
set -euo pipefail
test "$(hostname)" = srv2261658
test -f /opt/credmais-sandbox/SANDBOX
root=/opt/credmais-sandbox
cd "${SANDBOX_WORKTREE:-$root/current}"
exec 9> "$root/check.lock"
flock -n 9 || { echo 'Outro check está em andamento.' >&2; exit 1; }
export NEXT_TELEMETRY_DISABLED=1
export NODE_OPTIONS=--max-old-space-size=3072
pnpm lint
pnpm typecheck
node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test --test-concurrency=2 tests/*.test.mjs
PG_BIN=/usr/lib/postgresql/16/bin PG_MODULES="$root/tools/node_modules" node scripts/run-sql-tests-local.mjs
was_active=false
if systemctl is-active --quiet credmais-sandbox-app; then
  was_active=true
  sudo systemctl stop credmais-sandbox-app
fi
trap 'if $was_active; then sudo systemctl start credmais-sandbox-app; fi' EXIT
pnpm build
