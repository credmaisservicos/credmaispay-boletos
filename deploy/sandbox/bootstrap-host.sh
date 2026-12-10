#!/usr/bin/env bash
# Run as root on the dedicated, empty sandbox VPS.
set -euo pipefail
test "$(id -u)" = 0
test "$(hostname)" = srv2261658 || { echo 'Wrong sandbox host' >&2; exit 1; }
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq ca-certificates curl git gnupg build-essential python3 python3-venv jq unzip xz-utils rsync ripgrep sudo postgresql-client
install -m 0755 -d /etc/apt/keyrings
curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
chmod a+r /etc/apt/keyrings/docker.asc
printf '%s\n' 'Types: deb' 'URIs: https://download.docker.com/linux/ubuntu' 'Suites: noble' 'Components: stable' 'Architectures: amd64' 'Signed-By: /etc/apt/keyrings/docker.asc' > /etc/apt/sources.list.d/docker.sources
apt-get update -qq
apt-get install -y -qq docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
if ! id sandbox >/dev/null 2>&1; then useradd -m -s /bin/bash sandbox; fi
usermod -aG sudo,docker sandbox
printf '%s\n' 'sandbox ALL=(ALL) NOPASSWD:ALL' > /etc/sudoers.d/credmais-sandbox
chmod 440 /etc/sudoers.d/credmais-sandbox
visudo -cf /etc/sudoers.d/credmais-sandbox
install -d -m 700 -o sandbox -g sandbox /home/sandbox/.ssh
if ! test -f /home/sandbox/.ssh/authorized_keys; then
  install -m 600 -o sandbox -g sandbox /root/.ssh/authorized_keys /home/sandbox/.ssh/authorized_keys
fi
install -d -m 750 -o sandbox -g sandbox /opt/credmais-sandbox
install -d -m 700 -o sandbox -g sandbox /opt/credmais-sandbox/private
install -d -m 750 -o sandbox -g sandbox /opt/credmais-sandbox/logs /opt/credmais-sandbox/backups
if ! swapon --show=NAME --noheadings | grep -q .; then
  if ! test -e /swapfile; then fallocate -l 2G /swapfile; chmod 600 /swapfile; mkswap /swapfile; fi
  swapon /swapfile
  grep -q '^/swapfile ' /etc/fstab || printf '%s\n' '/swapfile none swap sw 0 0' >> /etc/fstab
fi
printf '%s\n' 'vm.swappiness=10' > /etc/sysctl.d/90-credmais-sandbox.conf
sysctl -p /etc/sysctl.d/90-credmais-sandbox.conf
if ! test -e /etc/docker/daemon.json; then
  printf '%s\n' '{"log-driver":"local","log-opts":{"max-size":"10m","max-file":"3"}}' > /etc/docker/daemon.json
  systemctl restart docker
fi
systemctl enable docker
scratch=$(mktemp -d /tmp/credmais-tools.XXXXXXXX)
trap 'rm -f "$scratch/node.tar.xz" "$scratch/SHASUMS256.txt"' EXIT
node_version=24.22.0
curl -fsSL "https://nodejs.org/dist/v${node_version}/SHASUMS256.txt" -o "$scratch/SHASUMS256.txt"
curl -fsSL "https://nodejs.org/dist/v${node_version}/node-v${node_version}-linux-x64.tar.xz" -o "$scratch/node.tar.xz"
expected=$(awk -v name="node-v${node_version}-linux-x64.tar.xz" '$2==name {print $1}' "$scratch/SHASUMS256.txt")
test -n "$expected"
printf '%s  %s\n' "$expected" "$scratch/node.tar.xz" | sha256sum -c -
tar -xJf "$scratch/node.tar.xz" -C /usr/local --strip-components=1
npm install -g pnpm@12.14.0
echo HOST_READY
node --version
pnpm --version
docker --version
docker compose version
