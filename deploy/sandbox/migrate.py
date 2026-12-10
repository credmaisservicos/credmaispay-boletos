#!/usr/bin/env python3
"""Apply versioned migrations only to the fixed, loopback sandbox database."""
import hashlib
import os
from pathlib import Path
import subprocess
import re
import fcntl

ROOT = Path('/opt/credmais-sandbox')
assert os.uname().nodename == 'srv2261658', 'Wrong sandbox host'
assert (ROOT / 'SANDBOX').is_file(), 'Sandbox marker missing'
checkout = (ROOT / 'current').resolve(strict=True)
assert checkout.is_relative_to(ROOT) and (checkout / '.git').exists(), 'Invalid sandbox checkout'
migrations = sorted((checkout / 'supabase/migrations').glob('*.sql'))
assert migrations, 'No sandbox migrations found'
lock = (ROOT / 'check.lock').open('a')
fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
environment = os.environ.copy()
environment['PGPASSWORD'] = 'postgres'
command = ['psql', '-h', '127.0.0.1', '-p', '54322', '-U', 'postgres', '-d', 'postgres', '-X', '-v', 'ON_ERROR_STOP=1', '-qAt']

def sql(statement):
    return subprocess.check_output(command, input=statement, text=True, env=environment).strip()

sql('create schema if not exists sandbox_ops; create table if not exists sandbox_ops.migrations(name text primary key, sha256 text not null, applied_at timestamptz not null default now());')
for migration in migrations:
    content = migration.read_text()
    # One historical file wraps itself in BEGIN/COMMIT; keep its receipt in the same transaction.
    if re.match(r'^\s*begin;', content, re.IGNORECASE):
        assert re.search(r'commit;\s*$', content, re.IGNORECASE), f'Unbalanced migration: {migration.name}'
        content = re.sub(r'^\s*begin;', '', content, count=1, flags=re.IGNORECASE)
        content = re.sub(r'commit;\s*$', '', content, count=1, flags=re.IGNORECASE)
    digest = hashlib.sha256(migration.read_bytes()).hexdigest()
    name = migration.name
    assert "'" not in name
    existing = sql(f"select sha256 from sandbox_ops.migrations where name='{name}'")
    if existing:
        assert existing == digest, f'Applied migration changed: {name}'
        continue
    sql(f"begin;\n{content}\n;insert into sandbox_ops.migrations(name,sha256) values('{name}','{digest}'); commit;")
    print(f'applied {name}', flush=True)
sql("notify pgrst, 'reload schema';")
print('SANDBOX_MIGRATIONS_READY', flush=True)
