#!/usr/bin/env python3
"""Generate sandbox-only configuration; never print secrets."""
import os
from pathlib import Path
import secrets
import shlex

root = Path('/opt/credmais-sandbox')
assert os.uname().nodename == 'srv2261658'
assert (root / 'SANDBOX').is_file()
os.umask(0o077)
values = {}
for line in (root / 'private/supabase.env').read_text().splitlines():
    if '=' in line:
        key, value = line.split('=', 1)
        values[key] = shlex.split(value)[0]
assert values['API_URL'] == 'http://127.0.0.1:54321'
target = root / 'private/app.env'
if not target.exists():
    app = {
        'NEXT_PUBLIC_SUPABASE_URL': values['API_URL'],
        'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY': values['ANON_KEY'],
        'SUPABASE_SECRET_KEY': values['SERVICE_ROLE_KEY'],
        'APP_URL': 'http://127.0.0.1:3100',
        'PUBLIC_SITE_URL': 'http://127.0.0.1:3100', 'PUBLIC_API_URL': 'http://127.0.0.1:3100',
        'ADMIN_HOST': '', 'STORE_HOST': '', 'CUSTOMER_HOST': '',
        'ADMIN_HOST_ALIASES': '', 'STORE_HOST_ALIASES': '',
        'ASAAS_ENABLED': 'false', 'ASAAS_PIX_AUTOMATIC_ENABLED': 'false',
        'ASAAS_ENV': 'sandbox', 'STORE_API_ENVIRONMENT': 'test',
        'STORE_WEBHOOKS_ENABLED': 'false', 'MONTHLY_REPORTS_SCHEDULED': 'false',
        'ENABLE_PRODUCTION_DEMO_PREVIEW': 'false', 'TURNSTILE_REQUIRED': 'false',
        'CONTRACT_IDENTITY_CAPTURE_ENABLED': '0', 'CONTRACT_IDENTITY_OCR_ENABLED': '0',
        'AI_REVIEW_MODEL': '', 'VISION_URL': '',
        'CRON_SECRET': secrets.token_hex(32), 'DEMO_LINK_SECRET': secrets.token_hex(32),
        'STORE_WEBHOOK_ENCRYPTION_KEY': secrets.token_hex(32),
        'NEXT_TELEMETRY_DISABLED': '1',
    }
    target.write_text(''.join(f'{key}={value}\n' for key, value in app.items()))
target.chmod(0o600)
link = root / 'app/.env.local'
if not link.exists():
    link.symlink_to(target)
print('SANDBOX_ENV_READY')
