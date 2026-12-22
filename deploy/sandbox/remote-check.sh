#!/usr/bin/env bash
# Runs heavy checks on the test VPS (credmais-sandbox-dev) against this branch: commits since main plus uncommitted and untracked files.
# Usage (Git Bash, from inside the checkout): bash deploy/sandbox/remote-check.sh "<command run in the repo root on the VPS>"
# Example: bash deploy/sandbox/remote-check.sh "pnpm typecheck && node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test tests/finance-workspaces.test.mjs"
# Only one check runs at a time on the VPS (flock); the local PC only builds a small patch.
set -euo pipefail
LOCAL="$(git rev-parse --show-toplevel)"
CMD="${1:?command required}"
cd "$LOCAL"
BASE=$(git merge-base HEAD origin/main)
TMP=$(mktemp -d)
git diff --binary "$BASE" > "$TMP/changes.patch"
git ls-files --others --exclude-standard -z | tar --null -cf "$TMP/untracked.tar" -T - 2>/dev/null || tar -cf "$TMP/untracked.tar" --files-from /dev/null
scp -q "$TMP/changes.patch" "$TMP/untracked.tar" credmais-sandbox-dev:/tmp/
rm -rf "$TMP"
ssh credmais-sandbox-dev "BASE=$BASE CMD=$(printf %q "$CMD") bash -s" <<'REMOTE_SCRIPT'
set -euo pipefail
REMOTE=/opt/credmais-sandbox/worktrees/agent-check
APP=/opt/credmais-sandbox/app
exec 9>/opt/credmais-sandbox/check.lock
flock 9
cd "$APP" && git fetch -q origin
if [ ! -d "$REMOTE/.git" ] && [ ! -f "$REMOTE/.git" ]; then git -C "$APP" worktree add -q --detach "$REMOTE" "$BASE"; fi
cd "$REMOTE"
git reset -q --hard "$BASE" && git clean -qfd -e node_modules -e .env.local
[ -e node_modules ] || ln -s "$APP/node_modules" node_modules
[ -e .env.local ] || ln -s "$APP/.env.local" .env.local
if [ -s /tmp/changes.patch ]; then git apply --whitespace=nowarn /tmp/changes.patch; fi
tar -xf /tmp/untracked.tar
echo "== remote check at $(git rev-parse --short HEAD) + local changes"
bash -c "$CMD"
REMOTE_SCRIPT
