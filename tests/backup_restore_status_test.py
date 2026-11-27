import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest


BASH = (Path(os.environ.get('ProgramFiles', 'C:/Program Files')) / 'Git/bin/bash.exe'
        if os.name == 'nt' else shutil.which('bash'))
SOURCE = Path(__file__).parents[1] / 'deploy/backup.sh'


@unittest.skipUnless(BASH and Path(BASH).is_file(), 'Bash is required')
class BackupRestoreStatusTest(unittest.TestCase):
    def exercise(self, verify_ok):
        source = SOURCE.read_text(encoding='utf-8')
        start = source.index('\nrestore=ok\n')
        end = source.index('\n(cd "$snapshot"', start)
        complete = next(line for line in source.splitlines() if line.endswith('> "$snapshot/COMPLETE"'))
        status = next(line for line in source.splitlines() if line.startswith("printf 'ok "))
        self.assertLess(end, source.index(complete))
        self.assertLess(source.index(complete), source.index(status))
        fail = next(line for line in source.splitlines() if line.startswith('fail()'))
        script = """
set -euo pipefail
snapshot="$PWD"
STATUS="$snapshot/backup-status"
APP="$snapshot"
DB=synthetic
ts=20261127_110000
size=4321
offsite=not_configured
: > database.dump
printf 'TABLE generated in this test\\n' > archive.list
docker() { SECONDS=$((SECONDS + 2)); }
date() { printf '%s\\n' '2026-11-27T11:00:00Z'; }
python3() { SECONDS=$((SECONDS + 4)); return "$verify_exit"; }
verify_exit=${1:?}
SECONDS=500
"""
        with tempfile.TemporaryDirectory(prefix='cmp-backup-status-') as scratch:
            root = Path(scratch)
            run = subprocess.run(
                [str(BASH), '-c', '\n'.join((script, fail, source[start:end], complete,
                 'SECONDS=$((SECONDS + 600))', status)), 'backup-status-qa', '0' if verify_ok else '1'],
                cwd=root, capture_output=True, text=True, timeout=10,
            )
            marker = root / 'COMPLETE'
            return run, marker.read_text() if marker.exists() else None, (root / 'backup-status').read_text()

    def test_success_records_only_restore_duration_in_both_markers(self):
        run, complete, status = self.exercise(verify_ok=True)
        self.assertEqual(run.returncode, 0, run.stderr)
        fields = dict(line.split('=', 1) for line in complete.splitlines())
        self.assertEqual(fields['restore'], 'ok')
        # Five fake Docker commands add 10 seconds and the verifier adds four.
        duration = int(fields['restore_duration_seconds'])
        self.assertGreaterEqual(duration, 14)
        self.assertLess(duration, 20)
        self.assertIn(f'restore=ok storage=ok offsite=not_configured restore_duration_seconds={duration}\n', status)

    def test_failed_restore_verification_never_writes_a_success_marker(self):
        run, complete, status = self.exercise(verify_ok=False)
        self.assertEqual(run.returncode, 1, run.stderr)
        self.assertIsNone(complete)
        self.assertEqual(status, 'error 2026-11-27T11:00:00Z restore_content\n')
