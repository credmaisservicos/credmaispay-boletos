import hashlib
import importlib.util
import io
import os
import pathlib
import re
import shutil
import subprocess
import tarfile
import tempfile
import unittest
from unittest.mock import patch


spec = importlib.util.spec_from_file_location('backup_offsite', pathlib.Path(__file__).parents[1] / 'deploy/backup-offsite.py')
offsite = importlib.util.module_from_spec(spec)
spec.loader.exec_module(offsite)


class BackupOffsiteTest(unittest.TestCase):
    def test_transport_parses_only_the_configured_host_and_path(self):
        self.assertEqual(offsite.parse_destination('backup@example.invalid:/backup/crediario/'),
                         ('backup@example.invalid', '/backup/crediario'))
        for invalid in ['backup@-bad:/data', 'backup@example.invalid:/', '-u@host:/data', 'u@host:/a/../b', 'u@host:/a b']:
            with self.subTest(invalid=invalid), self.assertRaises(ValueError):
                offsite.parse_destination(invalid)

    def test_receiver_checks_digest_and_preserves_unrelated_files(self):
        with tempfile.TemporaryDirectory() as directory:
            root = pathlib.Path(directory).resolve()
            (root / 'legacy-copy.sql').write_bytes(b'legacy')
            payload = b'opaque encrypted fixture bytes'
            digest = hashlib.sha256(payload).hexdigest()
            with self.assertRaises(ValueError):
                offsite.receive(root, '20261127_100000', digest, io.BytesIO(b'broken copy'))
            folder = root / 'crediario-encrypted-v1'
            self.assertEqual(list(folder.iterdir()), [])
            offsite.receive(root, '20261127_100000', digest, io.BytesIO(payload))
            offsite.receive(root, '20261127_100000', digest, io.BytesIO(payload))
            files = list(folder.iterdir())
            self.assertEqual(len(files), 1)
            self.assertEqual(files[0].read_bytes(), payload)
            self.assertTrue((root / 'legacy-copy.sql').exists())

    def test_retention_keeps_latest_in_seven_dates_four_weeks_and_twelve_months(self):
        with tempfile.TemporaryDirectory() as directory:
            folder = pathlib.Path(directory)
            digest = 'a' * 64
            for offset in range(440):
                day = offsite.datetime.date(2026, 11, 30) - offsite.datetime.timedelta(days=offset)
                (folder / offsite.archive_name(day.strftime('%Y%m%d') + '_230000', digest)).touch()
            (folder / 'external.txt').touch()
            offsite.prune(folder)
            retained = {file.name.split('-')[1] for file in folder.glob('*.gpg')}
            self.assertIn('20251231_230000', retained)
            self.assertNotIn('20251130_230000', retained)
            self.assertIn('20261124_230000', retained)
            self.assertIn('20261115_230000', retained)
            self.assertNotIn('20261113_230000', retained)
            self.assertEqual(len({stamp[:6] for stamp in retained}), 12)
            self.assertEqual(len(retained), 20)
            self.assertTrue((folder / 'external.txt').exists())

    @unittest.skipUnless(shutil.which('gpg') and shutil.which('gpgconf') and shutil.which('tar'), 'GPG and tar are required for the encryption proof')
    def test_real_public_key_encrypts_snapshot_and_separate_key_recovers(self):
        native_run = subprocess.run
        git_gpg = os.name == 'nt' and '/git/usr/bin/' in shutil.which('gpg').replace('\\', '/').lower()

        def run_gpg(args, **options):
            if git_gpg:
                args = ['/' + arg[0].lower() + arg[2:].replace('\\', '/') if re.match(r'^[A-Za-z]:[\\/]', arg) else arg for arg in args]
            return native_run(args, **options)

        with tempfile.TemporaryDirectory() as directory:
            root = pathlib.Path(directory)
            private = root / 'private'
            public = root / 'public'
            snapshot = root / 'snapshot-20261127_100000'
            for folder in (private, public, snapshot):
                folder.mkdir(mode=0o700)
            gpg_private = ['gpg', '--no-options', '--batch', '--pinentry-mode', 'loopback', '--passphrase', '', '--homedir', str(private)]
            gpg_public = ['gpg', '--no-options', '--batch', '--homedir', str(public)]
            marker = b'synthetic fixture; never a customer snapshot'
            files = {'database.dump': marker, 'COMPLETE': b'restore=ok', 'SHA256SUMS': b'synthetic-checksums'}
            for name, content in files.items():
                (snapshot / name).write_bytes(content)
            (snapshot / 'offsite.log').write_bytes(b'local operation log')
            try:
                run_gpg([*gpg_private, '--quick-generate-key', 'QA Backup <qa@example.invalid>', 'future-default', 'default', '1d'],
                        check=True, capture_output=True)
                keys = run_gpg([*gpg_private, '--with-colons', '--list-keys'], check=True, capture_output=True).stdout.decode()
                fingerprint = next(line.split(':')[9] for line in keys.splitlines() if line.startswith('fpr:'))
                key = run_gpg([*gpg_private, '--export', fingerprint], check=True, capture_output=True).stdout
                run_gpg([*gpg_public, '--import'], input=key, check=True, capture_output=True)
                encrypted = root / 'snapshot.tar.gpg'
                with patch.object(offsite.subprocess, 'run', side_effect=run_gpg):
                    offsite.encrypt(snapshot, encrypted, public, fingerprint)
                self.assertNotIn(marker, encrypted.read_bytes())
                self.assertNotEqual(run_gpg([*gpg_public, '--decrypt', str(encrypted)], capture_output=True).returncode, 0)
                recovered = run_gpg([*gpg_private, '--decrypt', str(encrypted)], check=True, capture_output=True).stdout
                with tarfile.open(fileobj=io.BytesIO(recovered)) as archive:
                    self.assertEqual(set(archive.getnames()), set(files))
                    self.assertEqual(archive.extractfile('database.dump').read(), marker)
            finally:
                for folder in (private, public):
                    run_gpg(['gpgconf', '--homedir', str(folder), '--kill', 'gpg-agent'], capture_output=True)


if __name__ == '__main__':
    unittest.main()
