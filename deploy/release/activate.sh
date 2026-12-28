#!/usr/bin/env bash
set -Eeuo pipefail
umask 077
release_tools=$(dirname -- "$(realpath -- "$0")")
source "$release_tools/common.sh"

mode=activate
case "${1:-}" in --check|--restore-image) mode=$1; shift ;; esac
if [ "$#" -ne 2 ]; then echo "Usage: activate.sh [--check|--restore-image] staging|production RELEASE_DIR" >&2; exit 2; fi
target=$1
read_release "$2"
case "$target" in
  staging)
    compose=/opt/crediario-staging
    compose_project=crediario_staging_app
    app=crediario-staging-app
    db=crediario_staging-db-1
    backup_dir=$compose/backups
    tag=crediario-boletos:staging
    rollback=crediario-boletos:staging-rollback-pre-$short
    app_lock=.app-staging.lock
    hosts=(staging.sejacredmais.com)
    ;;
  production)
    compose=/data/coolify/services/x9b64rxmrc4pq6e6smuakwiv
    compose_project=x9b64rxmrc4pq6e6smuakwiv
    coolify_app_service_uuid=x9b64rxmrc4pq6e6smuakwiv
    coolify_app_application_uuid=ibyhnmltvsnzewjrbxvyzyqf
    coolify_db_service_uuid=8hecdzp8gvo3zmkrjfkaxtqb
    backup_dir=/opt/crediario/backups
    tag=crediario-boletos:latest
    rollback=crediario-boletos:rollback-pre-$short
    app_lock=.app-deploy.lock
    hosts=(admin.credcompras.com loja.credcompras.com adminboletos.sejacredmais.com crediario.sejacredmais.com)
    ;;
  *) exit 2 ;;
esac

legacy_name() {
  [[ "$1" =~ ^sha256:[a-f0-9]{64}$ ]] || return 2
  printf 'rollback-image-%s.tar.gz\n' "${1#sha256:}"
}

verify_legacy_manifest() {
  local path=/opt/crediario/releases/${legacy_production_revision:0:12}/manifest.json
  [ -n "$legacy_production_manifest_sha" ] && [ -s "$path" ] &&
    printf '%s  %s\n' "$legacy_production_manifest_sha" "$path" | sha256sum --status --check --strict -
}

verify_legacy() {
  local archive="$1" checksum recorded
  read -r checksum recorded < "$archive.sha256" || return 1
  [[ "$checksum" =~ ^[a-f0-9]{64}$ ]] && [ "$recorded" = "$archive" ] || return 1
  printf '%s  %s\n' "$checksum" "$archive" | sha256sum --status --check --strict -
}

verify_rollback_archive() {
  local expected=$1 archive
  archive=$(legacy_name "$expected") || return 1
  if [ -e "$archive" ]; then
    verify_legacy "$archive"
  else
    python3 -I "$release_tools/rollback_oci.py" restore . "$expected" >/dev/null
  fi
}

save_rollback_archive() (
  local archive compact partial checksum
  exec 6>.rollback-artifacts.lock
  flock -w 120 6
  archive=$(legacy_name "$current")
  compact="${archive%.tar.gz}.oci"
  if [ -f "$archive" ] && [ -f "$archive.sha256" ] && verify_legacy "$archive"; then
    printf 'Reusing verified rollback archive %s\n' "$archive"
  elif [ -e "$archive" ] || { [ ! -e "$compact" ] && [ ! -e ../rollback-basis.txt ]; }; then
    partial=$(mktemp "$archive.XXXXXXXX")
    trap 'rm -f -- "$partial"' EXIT
    docker image save "$rollback" | gzip -1 > "$partial"
    gzip -t "$partial"
    checksum=$(sha256sum "$partial")
    mv -T -- "$partial" "$archive"
    printf '%s  %s\n' "${checksum%% *}" "$archive" > "$archive.sha256"
    verify_legacy "$archive"
    printf 'Verified rollback archive %s\n' "$archive"
  else
    if [ ! -e "$compact" ]; then
      docker image save "$rollback" | python3 -I "$release_tools/rollback_oci.py" create . "$current"
    fi
    verify_rollback_archive "$current"
    printf 'Verified compact rollback archive %s\n' "$compact"
  fi
  printf '%s\n' "$current" > "rollback-$target.digest"
)

install_rollback_image() {
  local expected="$1" archive
  archive=$(legacy_name "$expected") || return 1
  if ! inspect_image '{{.Id}}' "$expected" >/dev/null 2>&1; then
    if [ -e "$archive" ]; then
      verify_legacy "$archive" && docker image load -i "$archive" || return 1
    else
      python3 -I "$release_tools/rollback_oci.py" restore . "$expected" | docker image load || return 1
    fi
  fi
  test "$(inspect_image '{{.Id}}' "$expected")" = "$expected" || return 1
  local expected_revision
  expected_revision=$(image_revision "$expected")
  if [ "$expected_revision" != "$base_revision" ]; then
    if [ "$target" = staging ] && [ "$expected_revision" = "$staging_previous_revision" ]; then
      :
    elif [ "$target" = production ] && [ "$expected" = "$legacy_production_image" ] &&
      verify_legacy_manifest &&
      [ "$(docker run --pull never --rm --network none --read-only --no-healthcheck --entrypoint cat "$expected" /app/.next/BUILD_ID 2>/dev/null)" = "$legacy_production_build_id" ]; then
      :
    else
      echo "Rollback image does not match a recorded baseline." >&2
      return 1
    fi
  fi
  docker tag "$expected" "$rollback"
}

if [ "$mode" = --restore-image ]; then
  restored=$(cat "rollback-$target.digest")
  verify_rollback_archive "$restored"
  install_rollback_image "$restored"
  printf 'Verified image %s tagged as %s\n' "$restored" "$rollback"
  exit
fi

check_artifact
grep -Fxq "$digest" candidate-verified.txt
if [ "$target" = production ]; then
  grep -Fxq "$digest" production-approved.txt
fi

if [ "${#migrations[@]}" -gt 0 ]; then
  diff -u <(printf '%s\n' "${migrations[@]}") "db-applied-$target.sha256"
  sha256sum -c --strict "db-applied-$target.sha256"
  test -s "db-backup-$target.txt"
fi

backup_record=db-backup-$target.txt

read_live() {
  if [ "$target" = production ]; then
    app=$(coolify_container "$coolify_app_service_uuid" app)
    db=$(coolify_container "$coolify_db_service_uuid" db)
  fi
  current=$(docker inspect --format '{{.Image}}' "$app")
  test "$(inspect_image '{{.Id}}' "$tag")" = "$current"
  test "$(docker compose --project-directory "$compose" -f "$compose/docker-compose.yml" --project-name "$compose_project" config --format json | python3 -c 'import json,sys; print(json.load(sys.stdin)["services"]["app"]["image"])')" = "$tag"
  if [ "$current" != "$digest" ]; then
    live_revision=$(image_revision "$current")
    if [ "$live_revision" = "$base_revision" ]; then
      :
    elif [ "$target" = staging ] && [ -n "$staging_previous_revision" ] && [ "$live_revision" = "$staging_previous_revision" ]; then
      :
    elif [ "$target" = production ] && [ -n "$legacy_production_revision" ] &&
      [ "$legacy_production_revision" = "$base_revision" ] && [ "$current" = "$legacy_production_image" ] &&
      verify_legacy_manifest &&
      [ "$(docker run --pull never --rm --network none --read-only --no-healthcheck --entrypoint cat "$current" /app/.next/BUILD_ID 2>/dev/null)" = "$legacy_production_build_id" ]; then
      printf 'Accepted pinned legacy production image for revision %s\n' "$legacy_production_revision"
    else
      echo "Active image does not match a recorded release baseline." >&2
      return 1
    fi
  fi
  ready "$app" "$current"
}

check_endpoints() {
  check_internal_login "$app" "${hosts[@]}"
  local host status response
  is_recess_page() {
    if [ "$(date -u +%s)" -ge "$(date -u -d '2027-01-02T03:00:00Z' +%s)" ]; then return 1; fi
    if grep -Fq 'Um breve descanso' <<< "$1" && grep -Fq 'Feliz Natal' <<< "$1"; then return 0; fi
    grep -Fq 'SISTEMA EM MANUTENÇÃO' <<< "$1" && grep -Fq '2027' <<< "$1"
  }
  for host in "${hosts[@]}"; do
    response=$(curl --max-time 10 --retry 1 -sS -w '\n%{http_code}' "https://$host/entrar?release=$short")
    status=${response##*$'\n'}
    if [ "$target" = production ] && [ -f /etc/easypanel/traefik/config/crediario-maintenance.yaml ]; then
      test "$status" = 503
      grep -Fq 'Sistema em atualização' <<< "$response"
    else
      test "$status" = 200
      if ! is_recess_page "$response"; then grep -Fq 'class="auth-page"' <<< "$response"; fi
    fi
    printf '%s public login HTTP %s\n' "$host" "$status"
  done
  if [ "$target" = production ]; then
    response=$(curl --max-time 10 --retry 1 -sS -w '\n%{http_code}' 'https://cliente.credcompras.com/cliente')
    status=${response##*$'\n'}
    test "$status" = 200
    if ! is_recess_page "$response"; then grep -Fq 'class="auth-page capp-login"' <<< "$response"; fi
    printf 'cliente.credcompras.com portal HTTP %s\n' "$status"
    response=$(curl --max-time 10 --retry 1 -sS -w '\n%{http_code}' 'https://crediario.sejacredmais.com/cliente')
    status=${response##*$'\n'}
    test "$status" = 200
    if ! is_recess_page "$response"; then grep -Fq 'class="auth-page capp-login"' <<< "$response"; fi
    printf 'crediario.sejacredmais.com customer alias HTTP %s\n' "$status"
    response=$(curl --max-time 10 --retry 1 -sS -w '\n%{http_code}' 'https://credcompras.com/')
    status=${response##*$'\n'}
    test "$status" = 200
    if ! is_recess_page "$response"; then grep -Fq '<title>CredCompras | Crediário para sua loja</title>' <<< "$response"; fi
    printf 'credcompras.com public site HTTP %s\n' "$status"
    response=$(curl --max-time 10 --retry 1 --retry-max-time 2 -sS -w '\n%{http_code}' 'https://api.credcompras.com/api/v1/openapi.json')
    status=${response##*$'\n'}
    if [ "$status" = 200 ]; then
      grep -Fq '"openapi":"3.1.0"' <<< "$response"
      printf 'api.credcompras.com partner OpenAPI HTTP %s\n' "$status"
    elif [ "$target" = production ] && [ "$(date -u +%s)" -lt "$(date -u -d '2027-01-02T03:00:00Z' +%s)" ] \
      && [ "$status" = 503 ] && grep -Fq '"error":"system_maintenance"' <<< "$response"; then
      printf 'api.credcompras.com partner API is intentionally in maintenance (HTTP %s)\n' "$status"
    else
      echo "Partner OpenAPI returned unexpected HTTP $status." >&2
      return 1
    fi
    for api_host in api.credcompras.com api.sejacredmais.com; do
      status=$(curl --max-time 10 -sS -o /dev/null -w '%{http_code}' "https://$api_host/rest/v1/")
      test "$status" = 401
      printf '%s rejects anonymous Supabase access with HTTP %s\n' "$api_host" "$status"
    done
  fi
}

if [ "$mode" = --check ]; then
  read_live
  if [ -s "$backup_record" ]; then check_release_backup "$backup_dir" "$backup_record"; fi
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
  check_release_backup "$backup_dir" "$backup_record"
  check_endpoints
  echo "Already active and healthy in $target"
  exit
fi

release_backup "$db" "$backup_dir" "$backup_record"
docker tag "$current" "$rollback"
test "$(inspect_image '{{.Id}}' "$rollback")" = "$current"
save_rollback_archive

apply_image() {
  local expected=$1
  if [ "$target" = production ]; then
    docker compose --project-directory "$compose" -f "$compose/docker-compose.yml" --project-name "$compose_project" up -d --no-build --pull never --no-deps --force-recreate --wait --wait-timeout 120 app
    app=$(coolify_container "$coolify_app_service_uuid" app)
    ready "$app" "$expected"
    return
  fi
  docker compose --project-directory "$compose" -f "$compose/docker-compose.yml" --project-name "$compose_project" up -d --no-build --pull never --no-deps --force-recreate --wait --wait-timeout 120 app
}

restore() {
  local status=$?
  trap - EXIT INT TERM HUP
  if [ "$status" -ne 0 ]; then
    if install_rollback_image "$current" && docker tag "$rollback" "$tag" && apply_image "$current"; then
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
apply_image "$digest"
ready "$app" "$digest"
test "$(docker exec "$app" cat /app/.next/BUILD_ID)" = "$build_id"
check_endpoints
printf '%s\n' "$digest" > "activated-$target.txt"
trap - EXIT INT TERM HUP

# Old release folders only hold build packages and rollback archives (tens of GB on a shared disk). After a production
# activation keep the 15 newest, the current one and the compact rollback basis. Pruning never fails the release.
if [ "$target" = production ]; then
  (
    current_dir=$(basename -- "$PWD")
    cd .. || exit 0
    basis=$(sed -n '1s#/.*##p' rollback-basis.txt 2>/dev/null || true)
    ls -1dt -- */ 2>/dev/null | sed 's#/$##' | grep -E '^[a-f0-9]{12,40}$' | tail -n +16 | while IFS= read -r dir; do
      [ "$dir" = "$basis" ] || [ "$dir" = "$current_dir" ] || rm -rf -- "$dir"
    done
  ) || true
fi
printf '%s UTC %s %s rollback=%s\n' "$(date -u +%FT%TZ)" "$target" "$digest" "$rollback"
