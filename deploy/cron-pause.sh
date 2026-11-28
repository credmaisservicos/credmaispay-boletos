#!/bin/bash
set -Eeuo pipefail
umask 077

if [ "$#" -ne 2 ]; then echo "Usage: cron-pause.sh staging|production pause|resume" >&2; exit 2; fi
case "$1" in
  staging) root=/opt/crediario-staging; app=crediario-staging-app ;;
  production) root=/opt/crediario-boletos; app=crediario-boletos-app ;;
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
if [ "$mode" = pause ]; then touch -- "$marker"; fi
exec 9>"$dir/.dispatch.lock"
flock -x -w 240 9

reply=$(docker exec -e CMP_CRON_PAUSE_MODE="$mode" "$app" sh -c '
  wget -qO- -T 10 --header="Authorization: Bearer $CRON_SECRET" \
    --post-data="$CMP_CRON_PAUSE_MODE" http://127.0.0.1:3000/api/cron/pausa
')
case "$mode" in
  pause) test "$reply" = '{"paused":true}' ;;
  resume) test "$reply" = '{"paused":false}'; rm -f -- "$marker" ;;
esac
printf '%s %s %s\n' "$(date -Is)" "$1" "$reply"
