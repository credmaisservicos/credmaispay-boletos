#!/usr/bin/env bash
set -Eeuo pipefail
umask 077
source "$(dirname -- "$(realpath -- "$0")")/common.sh"

check_only=false
if [ "${1:-}" = --check ]; then check_only=true; shift; fi
if [ "$#" -ne 2 ]; then echo "Usage: activate.sh [--check] staging|production RELEASE_DIR" >&2; exit 2; fi
target=$1
read_release "$2"
case "$target" in
  staging)
    compose=/opt/crediario-staging
    app=crediario-staging-app
    db=crediario_staging-db-1
    tag=crediario-boletos:staging
    rollback=crediario-boletos:staging-rollback-pre-$short
    app_lock=.app-staging.lock
    hosts=(staging.sejacredmais.com)
    ;;
  production)
    compose=/opt/crediario-boletos
    app=crediario-boletos-app
    db=crediario_supabase-db-1
    tag=crediario-boletos:latest
    rollback=crediario-boletos:rollback-pre-$short
    app_lock=.app-deploy.lock
    hosts=(adminboletos.sejacredmais.com crediario.sejacredmais.com)
    ;;
  *) exit 2 ;;
esac
check_artifact
grep -Fxq "$digest" candidate-verified.txt
if [ "$target" = production ]; then
  grep -Fxq "$digest" activated-staging.txt
  grep -Fxq "$digest" staging-smoke-verified.txt
fi

if [ "${#migrations[@]}" -gt 0 ]; then
  diff -u <(printf '%s\n' "${migrations[@]}") "db-applied-$target.sha256"
  sha256sum -c --strict "db-applied-$target.sha256"
  test -s "db-backup-$target.txt"
fi

backup_record=db-backup-$target.txt
check_backup() {
  local snapshot
  snapshot=$(cat "$backup_record")
  case "$snapshot" in "$compose/backups/"*.sql.gz) ;; *) return 4 ;; esac
  gzip -t "$snapshot"
  (cd "$compose/backups" && test -f "$snapshot" && sha256sum -c "$snapshot.sha256")
}

read_live() {
  current=$(docker inspect --format '{{.Image}}' "$app")
  test "$(inspect_image '{{.Id}}' "$tag")" = "$current"
  test "$(docker compose --project-directory "$compose" -f "$compose/docker-compose.yml" config --images)" = "$tag"
  if [ "$current" != "$digest" ]; then
    test "$(image_revision "$current")" = "$base_revision"
  fi
  ready "$app" "$current"
}

check_endpoints() {
  check_internal_login "$app" "${hosts[@]}"
  local host status response
  for host in "${hosts[@]}"; do
    response=$(curl --max-time 10 --retry 1 -sS -w '\n%{http_code}' "https://$host/entrar?release=$short")
    status=${response##*$'\n'}
    if [ "$target" = production ] && [ -f /etc/easypanel/traefik/config/crediario-maintenance.yaml ]; then
      test "$status" = 503
      grep -Fq 'Sistema em atualização' <<< "$response"
    else
      test "$status" = 200
      grep -Fq 'class="auth-page"' <<< "$response"
    fi
    printf '%s public login HTTP %s\n' "$host" "$status"
  done
  if [ "$target" = production ]; then
    status=$(curl --max-time 10 -sS -o /dev/null -w '%{http_code}' 'https://api.sejacredmais.com/rest/v1/')
    test "$status" = 401
    printf 'api.sejacredmais.com rejects anonymous access with HTTP %s\n' "$status"
  fi
}

if "$check_only"; then
  read_live
  if [ -s "$backup_record" ]; then check_backup; fi
  check_endpoints
  printf '%s preflight passed for %s\n' "$target" "$revision"
  exit
fi

exec 8>"../.db-$target.lock"
flock -n 8
exec 9>"../$app_lock"
flock -n 9
read_live
if [ "$current" = "$digest" ]; then
  grep -Fxq "$digest" "activated-$target.txt"
  check_backup
  check_endpoints
  echo "Already active and healthy in $target"
  exit
fi

if [ ! -s "$backup_record" ]; then
  mkdir -p -- "$compose/backups"
  snapshot="$compose/backups/pre-$short-$(date -u +%Y%m%dT%H%M%SZ).sql.gz"
  test ! -e "$snapshot"
  docker exec -u postgres "$db" pg_dumpall -U postgres | gzip -1 > "$snapshot.partial"
  test -s "$snapshot.partial"
  gzip -t "$snapshot.partial"
  mv -- "$snapshot.partial" "$snapshot"
  sha256sum "$snapshot" > "$snapshot.sha256"
  printf '%s\n' "$snapshot" > "$backup_record"
fi
check_backup
docker tag "$current" "$rollback"
test "$(inspect_image '{{.Id}}' "$rollback")" = "$current"

apply_image() {
  docker compose --project-directory "$compose" -f "$compose/docker-compose.yml" up -d --no-build --pull never --no-deps --wait --wait-timeout 120 app
}

restore() {
  local status=$?
  trap - EXIT INT TERM HUP
  if [ "$status" -ne 0 ]; then
    if docker tag "$rollback" "$tag" && apply_image && ready "$app" "$current"; then
      printf 'Previous image restored in %s.\n' "$target" >&2
    else
      printf 'Image rollback failed in %s.\n' "$target" >&2
      exit 90
    fi
  fi
  exit "$status"
}

trap restore EXIT
trap 'exit 130' INT TERM HUP
docker tag "$digest" "$tag"
apply_image
ready "$app" "$digest"
test "$(docker exec "$app" cat /app/.next/BUILD_ID)" = "$build_id"
check_endpoints
printf '%s\n' "$digest" > "activated-$target.txt"
trap - EXIT INT TERM HUP
printf '%s UTC %s %s rollback=%s\n' "$(date -u +%FT%TZ)" "$target" "$digest" "$rollback"
