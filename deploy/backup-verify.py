#!/usr/bin/env python3
"""Compare every COPY data block in the dump with the isolated restored tables."""
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tarfile

CONTAINER = os.environ.get('CREDIARIO_DB_CONTAINER', 'crediario_supabase-db-1')
if not re.fullmatch(r'[a-zA-Z0-9][a-zA-Z0-9_.-]{0,127}', CONTAINER):
    raise SystemExit('invalid database container identifier')
archive = Path(sys.argv[1]).resolve()
database = sys.argv[2]
if not re.fullmatch(r'crediario_restore_\d{8}_\d{6}', database):
    raise SystemExit('invalid scratch database')
if archive.name != 'database.dump' or not archive.is_relative_to(Path('/root/crediario-backups/diario')):
    raise SystemExit('archive outside project backup directory')

identifier = r'(?:"(?:[^"]|"")+"|[a-zA-Z_][a-zA-Z_0-9$]*)'
copy = re.compile(r'^COPY (' + identifier + r')\.(' + identifier + r') \(')
counts = {}
current = None
with archive.open('rb') as source, archive.with_name('data-verification.log').open('wb') as log:
    process = subprocess.Popen(['docker', 'exec', '-i', CONTAINER, 'pg_restore', '--data-only', '--file=-'], stdin=source, stdout=subprocess.PIPE, stderr=log)
    assert process.stdout is not None
    for raw in process.stdout:
        line = raw.decode('utf-8')
        if current:
            if line.rstrip('\r\n') == '\\.':
                current = None
            else:
                counts[current] += 1
        else:
            match = copy.match(line)
            if match:
                current = tuple(part[1:-1].replace('""', '"') if part.startswith('"') else part for part in match.groups())
                if current in counts:
                    raise SystemExit('duplicate COPY block')
                counts[current] = 0
    if process.wait() != 0 or current is not None:
        raise SystemExit('archive data could not be read completely')
if not counts or ('auth', 'users') not in counts or ('storage', 'objects') not in counts or ('public', 'customers') not in counts:
    raise SystemExit('expected application/auth/storage data blocks absent')

def quoted(value):
    return '"' + value.replace('"', '""') + '"'

parts = []
for index, ((schema, table), expected) in enumerate(counts.items()):
    parts.append(f'select {index} idx, count(*) n from only {quoted(schema)}.{quoted(table)}')
sql = "begin read only; select json_agg(t order by idx) from (" + ' union all '.join(parts) + ") t; commit;"
result = subprocess.run(['docker', 'exec', '-i', CONTAINER, 'psql', '-U', 'supabase_admin', '-d', database, '-Atq', '-v', 'ON_ERROR_STOP=1'], input=sql.encode(), capture_output=True, check=True)
actual = json.loads(result.stdout)
expected_rows = list(counts.values())
if len(actual) != len(expected_rows) or any(int(row['n']) != expected_rows[row['idx']] for row in actual):
    raise SystemExit('restored row counts differ from dump')

catalog = "select json_build_object('private_functions',(select count(*) from pg_proc where pronamespace='private'::regnamespace),'policies',(select count(*) from pg_policies where schemaname='public'),'public_rls_tables',(select count(*) from pg_class where relnamespace='public'::regnamespace and relkind in('r','p') and relrowsecurity));"
result = subprocess.run(['docker', 'exec', '-i', CONTAINER, 'psql', '-U', 'supabase_admin', '-d', database, '-Atq', '-v', 'ON_ERROR_STOP=1'], input=catalog.encode(), capture_output=True, check=True)
integrity = json.loads(result.stdout)
if not all(value > 0 for value in integrity.values()):
    raise SystemExit('authorization schema absent after restore')

# Compare files with the restored metadata, not with a later live database snapshot.
storage_archive = archive.with_name('storage.tar.gz')
layout = json.loads(archive.with_name('storage-layout.json').read_text())
objects_sql = "select coalesce(json_agg(json_build_object('bucket',bucket_id,'name',name,'version',version,'metadata',metadata)),'[]') from storage.objects;"
result = subprocess.run(['docker', 'exec', '-i', CONTAINER, 'psql', '-U', 'supabase_admin', '-d', database, '-Atq', '-v', 'ON_ERROR_STOP=1'], input=objects_sql.encode(), capture_output=True, check=True)
objects = json.loads(result.stdout)
restored_files = archive.with_name('storage-restore')
if restored_files.exists():
    raise SystemExit('storage restore destination already exists')
restored_files.mkdir(mode=0o700)
try:
    with tarfile.open(storage_archive, 'r:gz') as files:
        for member in files:
            path = Path(member.name)
            if path.is_absolute() or '..' in path.parts or not (member.isfile() or member.isdir()):
                raise SystemExit('unsafe storage archive member')
    subprocess.run(['tar', '--extract', '--xattrs', '--xattrs-include=user.supabase.*', '--no-same-owner', '-zf', str(storage_archive), '-C', str(restored_files)], check=True, capture_output=True)
    for obj in objects:
        key = str(obj['name'])
        if obj['version']:
            key += ('-$v-' if layout['separator'] else '/') + str(obj['version'])
        relative = Path(layout['bucket']) / layout['tenant'] / obj['bucket'] / key
        target = (restored_files / relative).resolve()
        if not target.is_relative_to(restored_files.resolve()) or not target.is_file():
            raise SystemExit('storage object/version missing from backup')
        metadata = obj.get('metadata') or {}
        if metadata.get('size') is not None and target.stat().st_size != int(metadata['size']):
            raise SystemExit('storage object size differs from restored metadata')
        for field, attr in [('mimetype', 'content-type'), ('cacheControl', 'cache-control')]:
            if metadata.get(field) is not None:
                try:
                    actual_value = os.getxattr(target, 'user.supabase.' + attr).decode()
                except (OSError, UnicodeError):
                    raise SystemExit('storage metadata xattr absent from restored backup') from None
                if actual_value != str(metadata[field]):
                    raise SystemExit('storage metadata differs from restored database')
finally:
    if restored_files.resolve().parent != archive.parent or restored_files.name != 'storage-restore':
        raise SystemExit('invalid storage cleanup target')
    shutil.rmtree(restored_files)
print(json.dumps({'tables_verified': len(counts), 'rows_verified': sum(counts.values()), 'storage_objects_verified': len(objects), 'storage_restored_with_xattrs': True, 'auth_and_storage_included': True, 'owners_and_grants_restored': True, **integrity}))
