#!/usr/bin/env bash
set -euo pipefail
root=/opt/credmais-sandbox
test "$(hostname)" = srv2261658
test -f "$root/SANDBOX"
exec 9> "$root/check.lock"
flock -n 9 || { echo 'Aguarde o check em andamento antes de trocar a prévia.' >&2; exit 1; }
target=$(realpath -e "${1:?Informe o caminho do worktree de sandbox}")
case "$target" in "$root"/*) ;; *) echo 'Worktree fora do sandbox.' >&2; exit 1 ;; esac
test "$(git -C "$target" rev-parse --show-toplevel)" = "$target"
case "$(git -C "$target" remote get-url origin)" in
  git@github.com:credmaisservicos/credmaispay-boletos.git) ;;
  *) echo 'Repositório inesperado.' >&2; exit 1 ;;
esac
test -L "$target/.env.local"
test "$(readlink -f "$target/.env.local")" = "$root/private/app.env"
test -d "$target/node_modules"
if test -e "$root/current" && ! test -L "$root/current"; then
  echo 'current deve ser um link simbólico.' >&2; exit 1
fi
test ! -e "$root/current.next"
sudo systemctl stop credmais-sandbox-app
ln -s "$target" "$root/current.next"
mv -Tf "$root/current.next" "$root/current"
sudo systemctl start credmais-sandbox-app
printf 'Prévia selecionada: %s (%s)\n' "$target" "$(git -C "$target" branch --show-current)"
