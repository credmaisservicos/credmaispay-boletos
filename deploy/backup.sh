#!/bin/bash
# Project-only backup: full database/roles, Storage and app configuration.
set -euo pipefail
umask 077
APP=/opt/crediario-boletos
DB_SERVICE_UUID=g4qjjcw8brfjf5sfinmjmzzq
STORAGE_SERVICE_UUID=g4qjjcw8brfjf5sfinmjmzzq
DIR=/root/crediario-backups/diario
STATUS=$APP/backup-status
mkdir -p "$DIR"
chmod 700 "$DIR"
exec 9>"$APP/backup.lock"
flock -n 9 || exit 0

fail() { printf 'error %s %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$1" > "$STATUS"; echo "backup: $1" >&2; exit 1; }
coolify_container() {
  local uuid=$1 subname=$2
  local -a names
  mapfile -t names < <(docker ps --filter "label=coolify.serviceUuid=$uuid" --filter "label=coolify.service.subName=$subname" --format '{{.Names}}')
  [[ "${#names[@]}" = 1 ]] || fail "coolify_${subname}_container"
  printf '%s\n' "${names[0]}"
}
DB=$(coolify_container "$DB_SERVICE_UUID" db)
STORAGE_CONTAINER=$(coolify_container "$STORAGE_SERVICE_UUID" storage)
scratch=''
scratch_created=0
cleanup() {
  if [[ "$scratch_created" = 1 && "$scratch" =~ ^crediario_restore_[0-9]{8}_[0-9]{6}$ ]]; then
    docker exec "$DB" dropdb -U supabase_admin "$scratch" >/dev/null || echo 'backup: scratch cleanup failed' >&2
  fi
}
trap cleanup EXIT
trap 'fail unexpected_failure' ERR

ts=$(date -u +%Y%m%d_%H%M%S)
snapshot=$DIR/snapshot-$ts
mkdir -m 700 "$snapshot" || fail snapshot_directory
docker exec "$DB" pg_dump -U postgres -d postgres -Fc -Z 6 > "$snapshot/database.dump" || fail database_dump
docker exec "$DB" pg_dumpall -U postgres | gzip -6 > "$snapshot/cluster.sql.gz" || fail cluster_dump
gzip -t "$snapshot/cluster.sql.gz" || fail cluster_archive
gzip -dc "$snapshot/cluster.sql.gz" | tail -5 | grep -q 'PostgreSQL database cluster dump complete' || fail cluster_incomplete
docker exec -i "$DB" pg_restore --list < "$snapshot/database.dump" > "$snapshot/archive.list" || fail archive_list

storage=$(docker inspect "$STORAGE_CONTAINER" --format '{{range .Mounts}}{{if eq .Destination "/var/lib/storage"}}{{println .Source}}{{end}}{{end}}')
storage=$(realpath "$storage") || fail storage_path
case "$storage" in /etc/easypanel/projects/crediario/*) ;; *) fail storage_outside_project ;; esac
docker inspect "$STORAGE_CONTAINER" | python3 -c 'import json,sys; c=json.load(sys.stdin)[0]; e=dict(x.split("=",1) for x in c["Config"]["Env"] if "=" in x); assert e.get("STORAGE_BACKEND")=="file"; print(json.dumps({"image":c["Config"]["Image"],"bucket":e.get("GLOBAL_S3_BUCKET","stub"),"tenant":e.get("TENANT_ID","stub"),"separator":e.get("TUS_USE_FILE_VERSION_SEPARATOR", "false").lower()=="true"}))' > "$snapshot/storage-layout.json" || fail storage_layout
tar --format=pax --xattrs --xattrs-include='user.supabase.*' -czf "$snapshot/storage.tar.gz" -C "$storage" . || fail storage_archive
tar -tzf "$snapshot/storage.tar.gz" > "$snapshot/storage-files.txt" || fail storage_archive_invalid
config_files=(app.env docker-compose.yml cron.sh backup.sh backup-verify.py)
[[ ! -f "$APP/backup-offsite.py" ]] || config_files+=(backup-offsite.py)
[[ ! -f "$APP/backup.env" ]] || config_files+=(backup.env)
tar -czf "$snapshot/app-config.tar.gz" -C "$APP" "${config_files[@]}" -C /opt/coolify-migration/crediario/crediario_boletos compose.json || fail configuration_archive
tar -tzf "$snapshot/app-config.tar.gz" >/dev/null || fail configuration_archive_invalid

# Include this project's source config and Coolify's root-only environment files; database pages and Storage content have their own archives.
project=/etc/easypanel/projects/crediario
[[ "$(realpath "$project")" = "$project" ]] || fail supabase_configuration_path
dbdata=$(docker inspect "$DB" --format '{{range .Mounts}}{{if eq .Destination "/var/lib/postgresql/data"}}{{println .Source}}{{end}}{{end}}')
dbdata=$(realpath "$dbdata") || fail database_data_path
case "$dbdata" in "$project"/*) ;; *) fail database_data_outside_project ;; esac
coolify_supabase=/opt/coolify-migration/crediario/crediario_supabase
coolify_files=("$coolify_supabase"/compose.json "$coolify_supabase"/*.env)
coolify_names=("${coolify_files[@]##*/}")
tar --exclude='./*/.git' --exclude='./*/node_modules' --exclude="./${storage#"$project"/}" --exclude="./${dbdata#"$project"/}" -czf "$snapshot/supabase-config.tar.gz" -C "$project" . -C "$coolify_supabase" --transform='s,^\([^./][^/]*\)$,coolify-migration/\1,' "${coolify_names[@]}" || fail supabase_configuration_archive
tar -tzf "$snapshot/supabase-config.tar.gz" >/dev/null || fail supabase_configuration_archive_invalid
docker exec "$DB" tar -czf - -C /etc/postgresql-custom . > "$snapshot/postgres-config.tar.gz" || fail postgres_configuration_archive
tar -tzf "$snapshot/postgres-config.tar.gz" >/dev/null || fail postgres_configuration_archive_invalid
containers=$(docker ps -aq --filter "label=coolify.serviceUuid=$DB_SERVICE_UUID")
[[ -n "$containers" ]] || fail supabase_containers_absent
docker inspect $containers > "$snapshot/supabase-containers.json" || fail supabase_container_configuration
cp /etc/easypanel/traefik/config/crediario.yaml "$snapshot/crediario-traefik.yaml" || fail project_routes

restore=ok
restore_started=$SECONDS
  scratch=crediario_restore_$ts
  [[ "$scratch" =~ ^crediario_restore_[0-9]{8}_[0-9]{6}$ ]] || fail scratch_name
  docker exec "$DB" createdb -U supabase_admin -O postgres "$scratch" || fail scratch_create
  scratch_created=1
  # pg_graphql creates this wrapper lazily. Exclude only its unrelated extension ACL.
  sed '/ACL.*graphql_public.*FUNCTION graphql(/d' "$snapshot/archive.list" > "$snapshot/restore.list"
  docker cp "$snapshot/restore.list" "$DB:/tmp/crediario-restore-$ts.list" >/dev/null || fail restore_list
  docker exec -i "$DB" pg_restore -U supabase_admin -d "$scratch" --exit-on-error --use-list="/tmp/crediario-restore-$ts.list" < "$snapshot/database.dump" > "$snapshot/restore.log" 2>&1 || fail restore_failed
  CREDIARIO_DB_CONTAINER="$DB" python3 "$APP/backup-verify.py" "$snapshot/database.dump" "$scratch" > "$snapshot/restore-verification.json" || fail restore_content
  docker exec "$DB" dropdb -U supabase_admin "$scratch" || fail scratch_drop
  scratch_created=0
  docker exec "$DB" rm -f "/tmp/crediario-restore-$ts.list"
restore_duration_seconds=$((SECONDS - restore_started))

(cd "$snapshot" && sha256sum database.dump cluster.sql.gz storage.tar.gz storage-layout.json app-config.tar.gz supabase-config.tar.gz postgres-config.tar.gz supabase-containers.json crediario-traefik.yaml > SHA256SUMS && sha256sum -c SHA256SUMS >/dev/null) || fail checksums
printf 'completed_at=%s\nrestore=%s\nrestore_duration_seconds=%s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$restore" "$restore_duration_seconds" > "$snapshot/COMPLETE"

# Retention is limited to the fixed project directory, after a complete new backup.
[[ "$(realpath "$DIR")" = /root/crediario-backups/diario ]] || fail retention_path
find "$DIR" -mindepth 1 -maxdepth 1 -type d -name 'snapshot-*' -mtime +1 -exec rm -rf -- {} +
find "$DIR" -maxdepth 1 -type f -name 'crediario-*.dump' -mtime +1 -delete

# Optional encrypted copy over verified SSH.
offsite=not_configured
if [[ -f "$APP/backup.env" ]]; then
  [[ "$(stat -c %a "$APP/backup.env")" = 600 && "$(stat -c %u "$APP/backup.env")" = 0 ]] || fail unsafe_backup_configuration
  source "$APP/backup.env"
fi
if [[ -n "${BACKUP_OFFSITE_DEST:-}" ]]; then
  export BACKUP_OFFSITE_DEST BACKUP_OFFSITE_GPG_HOME BACKUP_OFFSITE_RECIPIENT
  python3 "$APP/backup-offsite.py" send "$snapshot" > "$snapshot/offsite.log" 2>&1 || fail offsite_copy
  offsite=ok
fi

size=$(du -sb "$snapshot" | cut -f1)
printf 'ok %s size=%s restore=%s storage=ok offsite=%s restore_duration_seconds=%s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$size" "$restore" "$offsite" "$restore_duration_seconds" > "$STATUS"
