#!/usr/bin/env bash
set -euo pipefail
# Local workspaces are intentionally left lightweight.
if [ "$(hostname)" != srv2261658 ]; then
  echo 'Sandbox setup: escolha CredMais Sandbox (VPS) para executar remotamente.'
  exit 0
fi
test -f /opt/credmais-sandbox/SANDBOX
pnpm install --frozen-lockfile
if ! test -e .env.local; then
  ln -s /opt/credmais-sandbox/private/app.env .env.local
fi
echo 'Worktree pronto. Banco compartilhado de sandbox; testes SQL usam banco descartável.'
echo "Para exibir este código: bash deploy/sandbox/select-worktree.sh '$PWD'"
