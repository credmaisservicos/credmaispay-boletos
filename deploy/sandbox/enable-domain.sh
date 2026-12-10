#!/usr/bin/env bash
set -euo pipefail

test "$(id -u)" = 0
test "$(hostname)" = srv2261658 || { echo 'Wrong sandbox host' >&2; exit 1; }
root=/opt/credmais-sandbox
test -f "$root/SANDBOX"
repo="$root/current"
public_ip=179.197.233.78
hosts=(credcompras.com admin.credcompras.com api.credcompras.com)

for host in "${hosts[@]}"; do
  if ! getent ahostsv4 "$host" | awk -v ip="$public_ip" '$1 == ip { found=1 } END { exit !found }'; then
    echo "DNS de $host ainda não aponta para $public_ip" >&2
    exit 1
  fi
done

if ! command -v caddy >/dev/null 2>&1; then
  export DEBIAN_FRONTEND=noninteractive
  apt-get update -qq
  apt-get install -y -qq debian-keyring debian-archive-keyring apt-transport-https curl gpg
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor --yes -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' > /etc/apt/sources.list.d/caddy-stable.list
  chmod o+r /usr/share/keyrings/caddy-stable-archive-keyring.gpg /etc/apt/sources.list.d/caddy-stable.list
  apt-get update -qq
  apt-get install -y -qq caddy
fi

install -o root -g caddy -m 0640 "$repo/deploy/sandbox/Caddyfile" /etc/caddy/Caddyfile
caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile

python3 - <<'PY'
from pathlib import Path

path = Path('/opt/credmais-sandbox/private/app.env')
updates = {
    'NEXT_PUBLIC_SUPABASE_URL': 'https://api.credcompras.com',
    'SUPABASE_INTERNAL_URL': 'http://127.0.0.1:54321',
    'APP_URL': 'https://credcompras.com',
    'ADMIN_HOST': 'admin.credcompras.com',
    'STORE_HOST': 'credcompras.com',
}
lines = path.read_text().splitlines()
seen = set()
result = []
for line in lines:
    key = line.split('=', 1)[0] if '=' in line else None
    if key in updates:
        if key not in seen:
            result.append(f'{key}={updates[key]}')
            seen.add(key)
    else:
        result.append(line)
for key, value in updates.items():
    if key not in seen:
        result.append(f'{key}={value}')
path.write_text('\n'.join(result) + '\n')
path.chmod(0o600)
PY

printf '%s\n' 'API_EXTERNAL_URL=https://api.credcompras.com/auth/v1' > "$root/private/platform.env"
chown sandbox:sandbox "$root/private/platform.env"
chmod 0600 "$root/private/platform.env"
install -m 0600 "$repo/deploy/sandbox/supabase.toml" "$root/platform/supabase/config.toml"
sudo -u sandbox bash "$repo/deploy/sandbox/start-platform.sh"
install -m 0644 "$repo/deploy/sandbox/credmais-sandbox-public-preview.service" /etc/systemd/system/credmais-sandbox-public-preview.service
systemctl daemon-reload

dev_stopped=0
restart_dev() {
  if test "$dev_stopped" = 1; then systemctl start credmais-sandbox-app; fi
}
trap restart_dev EXIT
systemctl stop credmais-sandbox-app
dev_stopped=1
runuser -u sandbox -- bash -c "cd '$repo' && /usr/local/bin/pnpm build"
systemctl enable credmais-sandbox-public-preview.service
if systemctl is-active --quiet credmais-sandbox-public-preview.service; then
  systemctl restart credmais-sandbox-public-preview.service
else
  systemctl start credmais-sandbox-public-preview.service
fi
curl --fail --silent --show-error http://127.0.0.1:3200/entrar >/dev/null
ufw allow 80/tcp
ufw allow 443/tcp
systemctl enable --now caddy
systemctl reload caddy
systemctl start credmais-sandbox-app
dev_stopped=0
trap - EXIT
echo SANDBOX_DOMAIN_ENABLED
