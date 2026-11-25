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
emit_sql_fixture() {
  local file="$1"
  local state="${fixture_state[$file]:-}"
  case "$state" in
    done) return 0 ;;
    visiting) echo "SQL fixture dependency cycle at $file" >&2; return 1 ;;
  esac
  [ -f "$file" ] || { echo "SQL fixture dependency not found: $file" >&2; return 1; }
  fixture_state["$file"]=visiting
  local dep
  while IFS= read -r dep; do
    [ -n "$dep" ] || continue
    [[ "$dep" =~ ^[A-Za-z0-9_-]+\.sql$ ]] || { echo "invalid SQL fixture dependency: $dep" >&2; return 1; }
    emit_sql_fixture "tests/db/$dep" || return 1
  done < <(sed -n 's/^-- requires: //p' "$file" | tr -d '\r')
  cat "$file"
  fixture_state["$file"]=done
}
for f in tests/db/*.sql; do
  # "-- requires: other.sql" lines name fixtures a test reuses; they run first in the same transaction.
  if out=$( { echo "begin;"; declare -A fixture_state=(); emit_sql_fixture "$f" || exit 2; echo "rollback;"; } | psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -q -t -A 2>&1 ); then
    echo "ok   $f"
  else
    echo "FAIL $f"; echo "$out" | tail -20; failed=1
  fi
done
exit $failed
