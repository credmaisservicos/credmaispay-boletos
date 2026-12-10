#!/usr/bin/env bash
set -euo pipefail
test "$(id -un)" = sandbox
test "$(hostname)" = srv2261658
root=/opt/credmais-sandbox
install -d -m 700 "$HOME/.ssh"
if ! test -f "$HOME/.ssh/config"; then
  printf '%s\n' 'Host github.com' '  IdentityFile ~/.ssh/github_credmais_ed25519' '  IdentitiesOnly yes' '  StrictHostKeyChecking accept-new' > "$HOME/.ssh/config"
fi
chmod 600 "$HOME/.ssh/config"
export GIT_TERMINAL_PROMPT=0
if ! test -d "$root/app/.git"; then
  git clone git@github.com:credmaisservicos/credmaispay-boletos.git "$root/app"
fi
git -C "$root/app" config user.name credmaisservicos
git -C "$root/app" config user.email 330719737+credmaisservicos@users.noreply.github.com
cd "$root/app"
pnpm install --frozen-lockfile
if ! test -e "$root/current"; then ln -s "$root/app" "$root/current"; fi
install -d -m 750 "$root/platform"
cd "$root/platform"
test -f supabase/config.toml || supabase init
install -m 600 "$root/app/deploy/sandbox/supabase.toml" supabase/config.toml
if ! test -f "$root/private/auth-hook-ready"; then
  sed -i '/^\[auth.hook.send_sms\]/{n;s/^enabled = true$/enabled = false/;}' supabase/config.toml
fi
echo REPOSITORY_READY
