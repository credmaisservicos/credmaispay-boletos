#!/usr/bin/env bash
set -Eeuo pipefail
umask 077
source "$(dirname -- "$(realpath -- "$0")")/common.sh"

plan_only=false
if [ "${1:-}" = --plan ]; then plan_only=true; shift; fi
if [ "$#" -ne 2 ]; then echo "Usage: apply-migrations.sh [--plan] staging|production RELEASE_DIR" >&2; exit 2; fi
target=$1
read_release "$2"
case "$target" in
  staging) db=crediario_staging-db-1; compose=/opt/crediario-staging; backup_dir=$compose/backups ;;
  production) db_service_uuid=g4qjjcw8brfjf5sfinmjmzzq; compose=/opt/crediario-boletos; backup_dir=$compose/backups ;;
  *) exit 2 ;;
esac

if [ "$target" = production ]; then db=$(coolify_container "$db_service_uuid" db); fi

if [ "${#migrations[@]}" -eq 0 ]; then echo "No migrations in this release"; exit; fi
check_artifact
printf '%s\n' "${migrations[@]}" | sha256sum -c --strict -

sql() {
  docker exec -u postgres "$db" psql -XqAt -U postgres -d postgres -v ON_ERROR_STOP=1 "$@"
}

if ! "$plan_only"; then
  grep -Fxq "$digest" candidate-verified.txt
  if [ "$target" = production ]; then
    grep -Fxq "$digest" activated-staging.txt
    grep -Fxq "$digest" staging-smoke-verified.txt
  fi
  exec 8>"../.db-$target.lock"
  flock -n 8
fi

ledger=$(sql -c "select to_regclass('ops.applied_migrations') is not null")
latest=""
if [ "$ledger" = t ]; then
  latest=$(sql -c "select coalesce(max(version),'') from ops.applied_migrations")
else
  test "${#migrations[@]}" -eq 1 && [[ "${migrations[0]}" == *'  202611270479_release_migration_ledger.sql' ]] ||
    { echo "Initialize the migration ledger before applying other releases." >&2; exit 4; }
fi

declare -a pending=()
for entry in "${migrations[@]}"; do
  read -r checksum file <<< "$entry"
  version=${file%%_*}
  recorded=""
  if [ "$ledger" = t ]; then
    recorded=$(sql -c "select file_sha256 from ops.applied_migrations where version = '$version'")
  fi
  if [ -n "$recorded" ]; then
    if [ "$recorded" != "$checksum" ]; then
      echo "Recorded checksum differs for $version." >&2
      exit 5
    fi
    printf 'applied %s\n' "$file"
  else
    if [[ "$version" < "$latest" || "$version" == "$latest" ]]; then
      echo "Version $version predates the latest recorded migration. Reconcile the history." >&2
      exit 6
    fi
    pending+=("$entry")
    printf 'pending %s\n' "$file"
  fi
done

if "$plan_only"; then exit; fi
backup_record=db-backup-$target.txt
release_backup "$db" "$backup_dir" "$backup_record"

for entry in "${pending[@]}"; do
  read -r checksum file <<< "$entry"
  version=${file%%_*}
  log="migration-$target-$version.log"
  if ! {
    printf "SET LOCAL ROLE postgres;\nSET LOCAL lock_timeout = '8s';\nSET LOCAL statement_timeout = '240s';\n"
    printf 'SELECT pg_catalog.pg_advisory_xact_lock(767522113);\n'
    cat -- "$file"
    printf "\nINSERT INTO ops.applied_migrations (version, file_sha256, release_tag) VALUES ('%s','%s','release-%s');\n" "$version" "$checksum" "$short"
    printf "NOTIFY pgrst, 'reload schema';\n"
  } | docker exec -u postgres -i "$db" psql -Xq -U supabase_admin -d postgres -v ON_ERROR_STOP=1 --single-transaction -f - >> "$log" 2>&1; then
    printf 'Migration %s failed. See %s in the release directory.\n' "$file" "$log" >&2
    exit 7
  fi
  test "$(sql -c "select file_sha256 from ops.applied_migrations where version = '$version'")" = "$checksum"
  printf 'recorded %s\n' "$file"
done

printf '%s\n' "${migrations[@]}" > "db-applied-$target.sha256"
