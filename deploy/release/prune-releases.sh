#!/usr/bin/env bash
# Keeps the newest release directories (with their rollback archives) and the image tags of those releases.
# Never touches the image of the running app container or crediario-boletos:latest: on this host's containerd
# image store, removing an image's last tag deletes it even while a container uses it.
# Usage: prune-releases.sh [--keep N] [--apply]   (without --apply it only prints what it would remove)
set -euo pipefail
keep=6
apply=false
while [ $# -gt 0 ]; do
  case "$1" in
    --keep) keep=$2; shift 2 ;;
    --apply) apply=true; shift ;;
    *) echo "usage: $0 [--keep N] [--apply]" >&2; exit 2 ;;
  esac
done
[[ "$keep" =~ ^[0-9]+$ ]] && [ "$keep" -ge 3 ] || { echo "--keep must be 3 or more" >&2; exit 2; }

releases=/opt/crediario/releases
app=$(docker ps --filter "label=coolify.serviceUuid=x9b64rxmrc4pq6e6smuakwiv" --filter "label=coolify.service.subName=app" --format '{{.Names}}' | head -1)
[ -n "$app" ] || { echo "app container not found" >&2; exit 1; }
running=$(docker inspect -f '{{.Image}}' "$app")
latest=$(docker image inspect -f '{{.Id}}' crediario-boletos:latest 2>/dev/null || true)
[ -n "$running" ] || { echo "running image not found" >&2; exit 1; }

mapfile -t dirs < <(find "$releases" -mindepth 1 -maxdepth 1 -type d -regextype posix-extended -regex '.*/[0-9a-f]{12}' -printf '%T@ %f\n' | sort -rn | awk '{print $2}')
kept=("${dirs[@]:0:$keep}")
old=("${dirs[@]:$keep}")
is_kept() { local name; for name in "${kept[@]}"; do [ "$name" = "$1" ] && return 0; done; return 1; }

run() { if $apply; then "$@"; else echo "would run: $*"; fi; }

for name in "${old[@]}"; do
  run rm -rf -- "${releases:?}/$name"
done

docker images crediario-boletos --format '{{.Tag}} {{.ID}}' | while read -r tag id; do
  case "$tag" in
    release-*) short=${tag#release-} ;;
    rollback-pre-*) short=${tag#rollback-pre-} ;;
    *) continue ;;
  esac
  is_kept "$short" && continue
  full=$(docker image inspect -f '{{.Id}}' "crediario-boletos:$tag")
  if [ "$full" = "$running" ] || [ "$full" = "$latest" ]; then echo "keeping $tag (running or latest)"; continue; fi
  run docker rmi "crediario-boletos:$tag"
done

if $apply; then docker image prune -f >/dev/null; fi
echo "kept releases: ${kept[*]}"
