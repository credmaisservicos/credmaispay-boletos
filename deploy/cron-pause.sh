#!/bin/bash
set -Eeuo pipefail
umask 077

if [ "$#" -ne 2 ]; then echo "Usage: cron-pause.sh staging|production pause|resume" >&2; exit 2; fi
case "$1" in
  staging) root=/opt/crediario-staging; app=crediario-staging-app ;;
  production) root=/opt/crediario-boletos; app_service_uuid=vdyr7lx96nydsyuou9mep4tl ;;
  *) exit 2 ;;
esac
case "$2" in pause|resume) mode=$2 ;; *) exit 2 ;; esac
test -d "$root"
dir="$root/cron-locks"
marker="$root/cron-paused"
mkdir -p -- "$dir"
exec 8>"$dir/.control.lock"
flock -x -w 240 8

# Prevent another dispatch before waiting for the current jobs to drain.
marker_created=0
if [ "$mode" = pause ] && [ ! -e "$marker" ]; then
  touch -- "$marker"
  marker_created=1
fi
cleanup_failed_pause() {
  local status=$?
  if [ "$status" -ne 0 ] && [ "$marker_created" = 1 ]; then rm -f -- "$marker"; fi
  exit "$status"
}
trap cleanup_failed_pause EXIT
exec 9>"$dir/.dispatch.lock"
flock -x -w 240 9

if [ "$1" = production ]; then
  mapfile -t apps < <(docker ps --filter "label=coolify.serviceUuid=$app_service_uuid" --filter 'label=coolify.service.subName=app' --format '{{.Names}}')
  [ "${#apps[@]}" -eq 1 ] || { echo 'Expected one running Coolify app container.' >&2; exit 1; }
  app=${apps[0]}
fi

reply=$(docker exec -e CMP_CRON_PAUSE_MODE="$mode" "$app" sh -c '
  wget -qO- -T 10 --header="Authorization: Bearer $CRON_SECRET" \
    --post-data="$CMP_CRON_PAUSE_MODE" http://127.0.0.1:3000/api/cron/pausa
')
case "$mode" in
  pause) test "$reply" = '{"paused":true}'; marker_created=0 ;;
  resume) test "$reply" = '{"paused":false}'; rm -f -- "$marker" ;;
esac
trap - EXIT
printf '%s %s %s\n' "$(date -Is)" "$1" "$reply"
