#!/usr/bin/env bash
set -euo pipefail
test "$(hostname)" = srv2261658
test -f /opt/credmais-sandbox/SANDBOX
cd /opt/credmais-sandbox/app
PGPASSWORD=postgres psql -h 127.0.0.1 -p 54322 -U postgres -d postgres -X -v ON_ERROR_STOP=1 -q -f deploy/sandbox/auth-hook.sql
touch /opt/credmais-sandbox/private/auth-hook-ready
install -m 600 deploy/sandbox/supabase.toml /opt/credmais-sandbox/platform/supabase/config.toml
