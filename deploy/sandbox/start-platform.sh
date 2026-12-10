#!/usr/bin/env bash
set -euo pipefail
test "$(hostname)" = srv2261658
test "$(id -un)" = sandbox
root=/opt/credmais-sandbox
umask 077
if test -f "$root/private/platform.env"; then
  set -a
  . "$root/private/platform.env"
  set +a
fi
if ! docker network inspect credmais_sandbox >/dev/null 2>&1; then
  docker network create --opt com.docker.network.bridge.host_binding_ipv4=127.0.0.1 credmais_sandbox >/dev/null
fi
supabase start --workdir "$root/platform" --network-id credmais_sandbox \
  -x studio,imgproxy,edge-runtime,logflare,vector,postgres-meta,supavisor \
  > "$root/private/platform-start.log" 2>&1
supabase status --workdir "$root/platform" -o env > "$root/private/supabase.env" 2> "$root/private/platform-status.log"
echo PLATFORM_READY
