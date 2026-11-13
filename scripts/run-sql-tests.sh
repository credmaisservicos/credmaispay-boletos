#!/usr/bin/env bash
# Applies every migration to an isolated database, then runs each tests/db/*.sql inside a transaction that is
# always rolled back. Usage: DATABASE_URL=postgresql://... scripts/run-sql-tests.sh [--skip-migrations]
set -euo pipefail
: "${DATABASE_URL:?DATABASE_URL is required (isolated database, never production)}"
cd "$(dirname "$0")/.."
if [ "${1:-}" != "--skip-migrations" ]; then
  for f in supabase/migrations/*.sql; do
    echo "migration $f"
    psql "$DATABASE_URL" -v ON_ERROR_STOP=1 --single-transaction -q -f "$f" > /dev/null
  done
fi
failed=0
for f in tests/db/*.sql; do
  # "-- requires: other.sql" lines name fixtures a test reuses; they run first in the same transaction.
  if out=$( { echo "begin;"; for dep in $(sed -n 's/^-- requires: //p' "$f" | tr -d ''); do cat "tests/db/$dep"; done; cat "$f"; echo "rollback;"; } | psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -q -t -A 2>&1 ); then
    echo "ok   $f"
  else
    echo "FAIL $f"; echo "$out" | tail -20; failed=1
  fi
done
exit $failed
