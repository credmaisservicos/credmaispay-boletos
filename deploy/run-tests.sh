#!/bin/sh
# Run only against a separately deployed QA Compose project. "full" creates and removes QA fixtures.
# Required: isolated project/app/db/source plus explicit QA values for Supabase URL, app URL,
# store/admin/customer hosts and all three internal endpoint overrides (set unused overrides to empty).
# Runtime app settings must match these QA values exactly; known production hosts are rejected.
#   CREDIMAISPAY_TEST_PROJECT=crediario_staging CREDIMAISPAY_TEST_APP=... CREDIMAISPAY_TEST_DB=... \
#   CREDIMAISPAY_TEST_SRC=/opt/crediario-staging/qa-source CREDIMAISPAY_TEST_SUPABASE_URL=... \
#   CREDIMAISPAY_TEST_APP_URL=... CREDIMAISPAY_TEST_STORE_HOST=... CREDIMAISPAY_TEST_ADMIN_HOST=... \
#   CREDIMAISPAY_TEST_CUSTOMER_HOST=... \
#   CREDIMAISPAY_TEST_SUPABASE_INTERNAL_URL= CREDIMAISPAY_TEST_SUPABASE_REST_INTERNAL_URL= \
#   CREDIMAISPAY_TEST_SUPABASE_AUTH_INTERNAL_URL= sh deploy/run-tests.sh [full]
set -u
fail() { echo "ERRO: $1" >&2; exit 2; }
: "${CREDIMAISPAY_TEST_PROJECT:?configure the isolated QA Compose project}"
: "${CREDIMAISPAY_TEST_APP:?configure the QA app container}"
: "${CREDIMAISPAY_TEST_DB:?configure the QA database container}"
: "${CREDIMAISPAY_TEST_SRC:?configure the matching QA source checkout}"
: "${CREDIMAISPAY_TEST_SUPABASE_URL:?set the public Supabase URL for the QA app}"
: "${CREDIMAISPAY_TEST_APP_URL:?set the application URL for the QA app}"
: "${CREDIMAISPAY_TEST_STORE_HOST:?set the store host for the QA app}"
: "${CREDIMAISPAY_TEST_ADMIN_HOST:?set the operator host for the QA app}"
: "${CREDIMAISPAY_TEST_CUSTOMER_HOST:?set the customer host for the QA app}"
: "${CREDIMAISPAY_TEST_SUPABASE_INTERNAL_URL?set the internal Supabase URL, empty when unused}"
: "${CREDIMAISPAY_TEST_SUPABASE_REST_INTERNAL_URL?set the internal Supabase REST URL, empty when unused}"
: "${CREDIMAISPAY_TEST_SUPABASE_AUTH_INTERNAL_URL?set the internal Supabase Auth URL, empty when unused}"

case "$CREDIMAISPAY_TEST_PROJECT" in
  crediario-test|crediario-test-*)
    APP_PROJECT_EXPECTED=$CREDIMAISPAY_TEST_PROJECT
    DB_PROJECT_EXPECTED=$CREDIMAISPAY_TEST_PROJECT
    ;;
  crediario_staging)
    APP_PROJECT_EXPECTED=crediario_staging_app
    DB_PROJECT_EXPECTED=crediario_staging
    ;;
  *) fail "Compose project is not an approved isolated QA target" ;;
esac
case "$CREDIMAISPAY_TEST_APP" in
  crediario-boletos-app|crediario_supabase-db-1|app-vdyr7lx96nydsyuou9mep4tl|db-g4qjjcw8brfjf5sfinmjmzzq) fail "production container name rejected" ;;
esac
case "$CREDIMAISPAY_TEST_DB" in
  crediario-boletos-app|crediario_supabase-db-1|app-vdyr7lx96nydsyuou9mep4tl|db-g4qjjcw8brfjf5sfinmjmzzq) fail "production container name rejected" ;;
esac
[ "$CREDIMAISPAY_TEST_APP" != "$CREDIMAISPAY_TEST_DB" ] || fail "app and database must be separate containers"

SRC=$(realpath "$CREDIMAISPAY_TEST_SRC") || fail "QA source checkout does not exist"
PRODUCTION_SRC=$(realpath /opt/crediario-boletos/src 2>/dev/null || echo /opt/crediario-boletos/src)
[ "$SRC" != "$PRODUCTION_SRC" ] || fail "production source checkout rejected"
[ -f "$SRC/tests/smoke.mjs" ] || fail "QA source checkout is missing tests/smoke.mjs"

APP_PROJECT=$(docker inspect --format '{{ index .Config.Labels "com.docker.compose.project" }}' "$CREDIMAISPAY_TEST_APP" 2>/dev/null) || fail "cannot inspect QA app container"
DB_PROJECT=$(docker inspect --format '{{ index .Config.Labels "com.docker.compose.project" }}' "$CREDIMAISPAY_TEST_DB" 2>/dev/null) || fail "cannot inspect QA database container"
[ "$APP_PROJECT" = "$APP_PROJECT_EXPECTED" ] || fail "app container is outside the configured QA Compose project"
[ "$DB_PROJECT" = "$DB_PROJECT_EXPECTED" ] || fail "database container is outside the configured QA Compose project"

# Pin the app's actual runtime endpoints to explicit QA values. Keep inspected env in memory only;
# it includes secrets and must never be printed by this runner.
APP_ENV=$(docker inspect --format '{{range .Config.Env}}{{println .}}{{end}}' "$CREDIMAISPAY_TEST_APP" 2>/dev/null) || fail "cannot inspect QA app settings"
container_env() {
  printf '%s\n' "$APP_ENV" | awk -F= -v key="$1" '$1 == key { sub(/^[^=]*=/, ""); print; found=1; exit } END { if (!found) exit 1 }'
}
assert_required_target() {
  actual=$(container_env "$1" 2>/dev/null) || actual=__MISSING__
  [ "$actual" = "$2" ] || fail "QA app setting $1 does not match its explicit test target"
}
assert_optional_target() {
  actual=$(container_env "$1" 2>/dev/null) || actual=
  [ "$actual" = "$2" ] || fail "QA app setting $1 does not match its explicit test target"
}
assert_host_target() {
  actual=$(container_env "$1" 2>/dev/null) || actual=
  if [ -z "$actual" ]; then
    [ "$CREDIMAISPAY_TEST_APP_URL" = "https://$2" ] || fail "unset QA app setting $1 requires the app origin as its test host"
  else
    [ "$actual" = "$2" ] || fail "QA app setting $1 does not match its explicit test target"
  fi
}
reject_production_target() {
  target=$(printf '%s' "$1" | tr '[:upper:]' '[:lower:]')
  host=${target#*://}
  host=${host%%/*}
  host=${host%%:*}
  host=${host%%\?*}
  case "$host" in
    credcompras.com|admin.credcompras.com|loja.credcompras.com|cliente.credcompras.com|api.credcompras.com|api.sejacredmais.com|crediario.sejacredmais.com|adminboletos.sejacredmais.com) fail "production host rejected from QA target $2" ;;
  esac
}
assert_required_target NEXT_PUBLIC_SUPABASE_URL "$CREDIMAISPAY_TEST_SUPABASE_URL"
assert_required_target APP_URL "$CREDIMAISPAY_TEST_APP_URL"
assert_host_target STORE_HOST "$CREDIMAISPAY_TEST_STORE_HOST"
assert_host_target ADMIN_HOST "$CREDIMAISPAY_TEST_ADMIN_HOST"
assert_host_target CUSTOMER_HOST "$CREDIMAISPAY_TEST_CUSTOMER_HOST"
assert_optional_target SUPABASE_INTERNAL_URL "$CREDIMAISPAY_TEST_SUPABASE_INTERNAL_URL"
assert_optional_target SUPABASE_REST_INTERNAL_URL "$CREDIMAISPAY_TEST_SUPABASE_REST_INTERNAL_URL"
assert_optional_target SUPABASE_AUTH_INTERNAL_URL "$CREDIMAISPAY_TEST_SUPABASE_AUTH_INTERNAL_URL"
reject_production_target "$CREDIMAISPAY_TEST_SUPABASE_URL" "public Supabase URL"
reject_production_target "$CREDIMAISPAY_TEST_APP_URL" "application URL"
reject_production_target "$CREDIMAISPAY_TEST_STORE_HOST" "store host"
reject_production_target "$CREDIMAISPAY_TEST_ADMIN_HOST" "operator host"
reject_production_target "$CREDIMAISPAY_TEST_CUSTOMER_HOST" "customer host"
reject_production_target "$CREDIMAISPAY_TEST_SUPABASE_INTERNAL_URL" "internal Supabase URL"
reject_production_target "$CREDIMAISPAY_TEST_SUPABASE_REST_INTERNAL_URL" "internal Supabase REST URL"
reject_production_target "$CREDIMAISPAY_TEST_SUPABASE_AUTH_INTERNAL_URL" "internal Supabase Auth URL"

APP=$CREDIMAISPAY_TEST_APP
DB=$CREDIMAISPAY_TEST_DB
QA_TEST_DIR="/tmp/crediario-qa-tests-$$"
QA_FIXTURES="$QA_TEST_DIR/fixtures"
qa_exec() {
  docker exec -e "STORE_HOST=$CREDIMAISPAY_TEST_STORE_HOST" -e "ADMIN_HOST=$CREDIMAISPAY_TEST_ADMIN_HOST" -e "CUSTOMER_HOST=$CREDIMAISPAY_TEST_CUSTOMER_HOST" -e "QA_BASE=http://127.0.0.1:3000" -e "QA_FIXTURES=$QA_FIXTURES" "$APP" "$@"
}
qa_exec_stdin() {
  docker exec -i -e "STORE_HOST=$CREDIMAISPAY_TEST_STORE_HOST" -e "ADMIN_HOST=$CREDIMAISPAY_TEST_ADMIN_HOST" -e "CUSTOMER_HOST=$CREDIMAISPAY_TEST_CUSTOMER_HOST" -e "QA_FIXTURES=$QA_FIXTURES" "$APP" "$@"
}
# Wait for the new container to answer (max ~60 s).
i=0; until docker exec "$APP" node -e "fetch('http://127.0.0.1:3000/entrar').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))" 2>/dev/null; do i=$((i+1)); [ "$i" -ge 30 ] && break; sleep 2; done
echo "== smoke"; qa_exec_stdin node --input-type=module - < "$SRC/tests/smoke.mjs"; rc=$?
if [ "${1:-}" = "full" ]; then
  if ! docker exec "$APP" mkdir -p "$QA_TEST_DIR" "$QA_FIXTURES" || ! docker cp "$SRC/tests/e2e/." "$APP:$QA_TEST_DIR/"; then
    echo "falha ao preparar arquivos E2E no container QA"
    rc=1
  else
    if [ -d "$SRC/tests/fixtures/vision" ]; then
      docker cp "$SRC/tests/fixtures/vision/." "$APP:$QA_FIXTURES/" || { echo "falha ao preparar fixtures de visão"; rc=1; }
    fi
    # API suites 00–33 run inside the app container; 34–39 control a real browser and run separately.
    for f in "$SRC"/tests/e2e/[0-2][0-9]-*.mjs "$SRC"/tests/e2e/3[0-3]-*.mjs "$SRC"/tests/e2e/40-*.mjs; do
      echo "== $(basename "$f")"
      if out=$(qa_exec node "$QA_TEST_DIR/$(basename "$f")" 2>&1); then
        echo "$out" | grep -v '^OK'
        echo "$out" | tail -1 | grep -qE '^([0-9]+)/\1 ok$' || rc=1
      else
        echo "$out" | grep -v '^OK' || true
        rc=1
      fi
    done
    qa_exec node "$QA_TEST_DIR/cleanup-storage.mjs" >/dev/null || { echo "falha ao remover arquivos QA"; rc=1; }
  fi
  docker exec -u 0 "$APP" rm -rf "$QA_TEST_DIR" || { echo "falha ao remover os módulos E2E do container QA"; rc=1; }
  if docker exec -i "$DB" psql -U postgres -qtA -v ON_ERROR_STOP=1 --single-transaction < "$SRC/tests/e2e/cleanup.sql" >/dev/null; then
    echo "dados de teste removidos"
  else
    echo "falha ao remover dados QA"
    rc=1
  fi
fi
[ "$rc" -eq 0 ] && echo "TESTES OK" || echo "TESTES COM FALHA"
exit "$rc"
