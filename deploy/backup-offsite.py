"""Copy the CredMaisPay snapshot through SSH after OpenPGP encryption."""

import datetime
import hashlib
import os
import re
import shlex
import subprocess
import sys
import tempfile
from pathlib import Path


DESTINATION = re.compile(r'([A-Za-z0-9_][A-Za-z0-9._-]*@[A-Za-z0-9][A-Za-z0-9.-]*):((?:/[A-Za-z0-9_-][A-Za-z0-9._-]*)+)/?')
FINGERPRINT = re.compile(r'(?:[A-Fa-f0-9]{40}|[A-Fa-f0-9]{64})')
ARCHIVE = re.compile(r'snapshot-([0-9]{8}_[0-9]{6})-([a-f0-9]{64})[.]tar[.]gpg')
CHUNK_SIZE = 1024 * 1024


def parse_destination(value):
    match = DESTINATION.fullmatch(value)
    if match is None:
        raise ValueError('invalid offsite destination')
    return match.groups()


def archive_name(stamp, digest):
    name = f'snapshot-{stamp}-{digest}.tar.gpg'
    if ARCHIVE.fullmatch(name) is None:
        raise ValueError('invalid archive timestamp or digest')
    datetime.datetime.strptime(stamp, '%Y%m%d_%H%M%S')
    return name


def prune(folder):
    limits = (7, 4, 12)
    periods = (set(), set(), set())
    for path in sorted(folder.iterdir(), reverse=True):
        match = ARCHIVE.fullmatch(path.name)
        if match is None or path.is_symlink() or not path.is_file():
            continue
        try:
            day = datetime.datetime.strptime(match[1], '%Y%m%d_%H%M%S').date()
        except ValueError:
            continue
        iso = day.isocalendar()
        keys = (day, (iso.year, iso.week), (day.year, day.month))
        fresh = [i for i, key in enumerate(keys) if key not in periods[i] and len(periods[i]) < limits[i]]
        for i in fresh:
            periods[i].add(keys[i])
        if not fresh:
            path.unlink(missing_ok=True)


def receive(root, stamp, digest, source):
    name = archive_name(stamp, digest)
    if root.resolve(strict=True) != root or not root.is_dir():
        raise ValueError('offsite root must be a canonical directory')
    folder = root / 'crediario-encrypted-v1'
    folder.mkdir(mode=0o700, exist_ok=True)
    if folder.is_symlink() or not folder.is_dir():
        raise ValueError('invalid project backup directory')
    destination = folder / name
    pending = None
    try:
        checksum = hashlib.sha256()
        with tempfile.NamedTemporaryFile(dir=folder, prefix='.pending-', delete=False) as output:
            pending = Path(output.name)
            for block in iter(lambda: source.read(CHUNK_SIZE), b''):
                checksum.update(block)
                output.write(block)
            output.flush()
            os.fsync(output.fileno())
        if checksum.hexdigest() != digest or pending.stat().st_size == 0:
            raise ValueError('offsite archive checksum mismatch')
        try:
            os.link(pending, destination)
        except FileExistsError:
            if destination.is_symlink() or not destination.is_file() or digest_file(destination) != digest:
                raise ValueError('invalid existing archive') from None
    finally:
        if pending is not None:
            pending.unlink(missing_ok=True)
    prune(folder)
    if os.name == 'posix':
        directory = os.open(folder, os.O_RDONLY | os.O_DIRECTORY)
        try:
            os.fsync(directory)
        finally:
            os.close(directory)


def digest_file(path):
    checksum = hashlib.sha256()
    with path.open('rb') as archive:
        for block in iter(lambda: archive.read(CHUNK_SIZE), b''):
            checksum.update(block)
    return checksum.hexdigest()


def encrypt(snapshot, archive, keyring, fingerprint):
    if not FINGERPRINT.fullmatch(fingerprint) or not keyring.is_dir():
        raise ValueError('configure the public-key ring and recipient fingerprint')
    names = sorted(item.name for item in snapshot.iterdir() if item.is_file() and item.name != 'offsite.log')
    if not {'SHA256SUMS', 'COMPLETE'}.issubset(names):
        raise ValueError('snapshot is incomplete')
    gpg = ['gpg', '--no-options', '--homedir', str(keyring), '--batch', '--no-tty', '--trust-model', 'always',
           '--compress-level', '0', '--output', str(archive), '--encrypt', '--recipient', fingerprint]
    with subprocess.Popen(['tar', '-C', str(snapshot), '-cf', '-', '--', *names], stdout=subprocess.PIPE) as tar:
        result = subprocess.run(gpg, stdin=tar.stdout, check=False)
        tar.stdout.close()
        if tar.wait() != 0 or result.returncode != 0:
            raise ValueError('offsite archive encryption failed')


def send(snapshot, stamp, destination, keyring, fingerprint):
    host, folder = parse_destination(destination)
    with tempfile.TemporaryDirectory(prefix='crediario-offsite-') as scratch:
        archive = Path(scratch) / 'snapshot.tar.gpg'
        encrypt(snapshot, archive, keyring, fingerprint)
        digest = digest_file(archive)
        command = shlex.join(['python3', '-c', Path(__file__).read_text(encoding='utf-8'), 'receive', folder, stamp, digest])
        with archive.open('rb') as payload:
            subprocess.run(['ssh', '-T', '-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=yes', host, command],
                           stdin=payload, check=True)


if __name__ == '__main__':
    if len(sys.argv) == 5 and sys.argv[1] == 'receive':
        receive(Path(sys.argv[2]), sys.argv[3], sys.argv[4], sys.stdin.buffer)
    elif len(sys.argv) == 3 and sys.argv[1] == 'send':
        snapshot = Path(sys.argv[2])
        send(snapshot, snapshot.name.removeprefix('snapshot-'), os.environ['BACKUP_OFFSITE_DEST'],
             Path(os.environ['BACKUP_OFFSITE_GPG_HOME']), os.environ['BACKUP_OFFSITE_RECIPIENT'])
    else:
        raise SystemExit('invalid offsite operation')
