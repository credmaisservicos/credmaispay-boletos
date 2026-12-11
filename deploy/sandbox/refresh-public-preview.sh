#!/usr/bin/env bash
set -euo pipefail

test "$(hostname)" = srv2261658 || { echo 'Wrong sandbox host' >&2; exit 1; }
root=/opt/credmais-sandbox
test -f "$root/SANDBOX"
repo="$root/current"
repo=$(realpath -- "$repo")
test "$(git -C "$repo" rev-parse --show-toplevel)" = "$repo"
cd "$repo"

while IFS= read -r line; do
  case "$line" in
    NEXT_PUBLIC_SUPABASE_URL=*|NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=*|PUBLIC_SITE_URL=*|PUBLIC_API_URL=*|ADMIN_HOST=*|STORE_HOST=*|CUSTOMER_HOST=*) export "$line" ;;
  esac
done < "$root/private/app.env"

exec 9> "$root/public-preview.lock"
flock -n 9 || { echo 'A public preview build is already running.' >&2; exit 1; }

restore_dev() {
  if test "${dev_stopped:-0}" = 1; then sudo systemctl start credmais-sandbox-app; fi
}
trap restore_dev EXIT
dev_stopped=0
sudo systemctl stop credmais-sandbox-app
dev_stopped=1
sudo systemctl stop credmais-sandbox-public-preview
pnpm build
sudo systemctl start credmais-sandbox-public-preview

ready=0
for attempt in {1..30}; do
  if curl --fail --silent --max-time 5 http://127.0.0.1:3200/entrar >/dev/null; then
    ready=1
    break
  fi
  sleep 1
done
test "$ready" = 1 || { echo 'Public preview did not become ready.' >&2; exit 1; }
sudo systemctl start credmais-sandbox-app
dev_stopped=0
trap - EXIT
echo SANDBOX_PUBLIC_PREVIEW_READY
