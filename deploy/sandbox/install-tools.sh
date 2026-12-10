#!/usr/bin/env bash
set -euo pipefail
test "$(id -u)" = 0
test "$(hostname)" = srv2261658
scratch=$(mktemp -d /tmp/credmais-cli.XXXXXXXX)
cd "$scratch"
version=3.1.0
archive="supabase_${version}_linux_amd64.tar.gz"
curl -fsSL "https://github.com/supabase/cli/releases/download/v${version}/$archive" -o "$archive"
curl -fsSL "https://github.com/supabase/cli/releases/download/v${version}/checksums.txt" -o checksums.txt
grep " $archive$" checksums.txt | sha256sum -c -
tar -xzf "$archive" supabase
install -m 755 supabase /usr/local/bin/supabase
npm install -g @openai/codex@0.172.0
apt-get install -y -qq postgresql-16
systemctl disable --now postgresql
install -d -m 750 -o sandbox -g sandbox /opt/credmais-sandbox/tools
sudo -u sandbox npm install --prefix /opt/credmais-sandbox/tools --no-audit --no-fund pg@8
if ! test -f /home/sandbox/.ssh/github_credmais_ed25519; then
  test ! -f /home/sandbox/.ssh/github_credmais_ed25519.pub
  sudo -u sandbox ssh-keygen -t ed25519 -N '' -C credmais-sandbox-github -f /home/sandbox/.ssh/github_credmais_ed25519
fi
test -f /home/sandbox/.ssh/github_credmais_ed25519.pub
supabase --version
