#!/usr/bin/env bash
# Builds a production release package on the test VPS, so no heavy build runs on the developer PC.
# Run on credmais-sandbox-dev: bash deploy/sandbox/build-release.sh <merge sha> <live sha> <live image digest> [full]
# Output: /opt/credmais-sandbox/artifacts/candidate-<sha8>. Without "full" it is an overlay on the live package
# (candidate-<live sha8> must exist); "full" builds the whole app. Then follow deploy/release/README.md.
set -euo pipefail
SHA="${1:?merge sha}" LIVE="${2:?live sha}" DIGEST="${3:?live image digest}" MODE="${4:-overlay}"
ART=/opt/credmais-sandbox/artifacts
WT=/opt/credmais-sandbox/worktrees/release
exec 9>/opt/credmais-sandbox/check.lock
flock 9
cd "$WT"
git fetch -q origin && git checkout -q --detach "$SHA" && git clean -fdq
SHA=$(git rev-parse HEAD)
sudo systemctl stop credmais-sandbox-app
trap 'sudo systemctl start credmais-sandbox-app' EXIT
set -a; . /opt/credmais-sandbox/private/release.env; set +a
ARGS=(--base "$LIVE" --output "$ART/candidate-${SHA:0:8}")
if [ "$MODE" != full ]; then ARGS+=(--overlay-from "$ART/candidate-${LIVE:0:8}" --overlay-image "$DIGEST"); fi
python3 deploy/release/prepare.py "${ARGS[@]}"
ls "$ART/candidate-${SHA:0:8}"
