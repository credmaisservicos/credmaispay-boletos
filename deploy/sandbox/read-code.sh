#!/usr/bin/env bash
# Print only to the user's private terminal (or pipe directly into the browser input).
set -euo pipefail
test "$(hostname)" = srv2261658
test -f /opt/credmais-sandbox/SANDBOX
case "${1:?Use operator ou store}" in
  operator) phone=15555550100 ;;
  store) phone=15555550101 ;;
  *) exit 1 ;;
esac
PGPASSWORD=postgres psql -h 127.0.0.1 -p 54322 -U postgres -d postgres -X -qAt \
  -c "select code from sandbox_ops.sms_outbox where phone='$phone' and created_at > now()-interval '5 minutes' order by created_at desc limit 1;"
