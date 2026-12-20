"""Build a sparse application package from two complete release artifacts."""

import hashlib
import json
from pathlib import PurePosixPath
import re
import shlex
import tarfile


APP_FILES = {"app/package.json", "app/server.js"}
APP_DIRS = {"app/.next", "app/public"}
PINO_ALIAS = re.compile(r"app/\.next/node_modules/pino-[a-f0-9]+")
NATIVE_SUFFIXES = {".node", ".exe", ".dll", ".pyd"}


def file_sha256(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def published_artifact(directory, revision, lockfile_sha):
    manifest = json.loads((directory / "manifest.json").read_text(encoding="utf-8"))
    archive = directory / "app.tar.gz"
    expected = manifest.get("fullArtifactSha256", manifest.get("artifactSha256"))
    if (manifest.get("commit") != revision
            or manifest.get("image") != f"crediario-boletos:release-{revision[:12]}"
            or manifest.get("lockfileSha256") != lockfile_sha
            or manifest.get("dryRun") is not False
            or file_sha256(archive) != expected):
        raise ValueError("O pacote completo da versão-base diverge do manifesto publicado.")
    return archive


def catalog(path):
    entries = {}
    with tarfile.open(path, "r:gz") as archive:
        for member in archive:
            name = member.name
            parsed = PurePosixPath(name)
            valid_root = name in APP_FILES or any(name == root or name.startswith(root + "/") for root in APP_DIRS)
            if (not valid_root or not name.isprintable() or "\\" in name or ".." in parsed.parts
                    or parsed.as_posix() != name or name in entries or member.mode & ~0o777
                    or not (member.isfile() or member.isdir())
                    or parsed.suffix.lower() in NATIVE_SUFFIXES or (name in APP_FILES and not member.isfile())
                    or (name in APP_DIRS and not member.isdir())):
                raise ValueError(f"Entrada inválida no pacote completo: {name!r}")
            if member.isdir():
                entries[name] = ("dir", member.mode)
            else:
                with archive.extractfile(member) as stream:
                    entries[name] = ("file", member.mode, hashlib.file_digest(stream, "sha256").hexdigest())
    if not (APP_FILES | APP_DIRS | {"app/.next/BUILD_ID"}) <= entries.keys():
        raise ValueError("O pacote completo não contém a árvore da aplicação.")
    for name in entries:
        for parent in PurePosixPath(name).parents:
            if parent.as_posix() in {"app", "."}:
                break
            if entries.get(parent.as_posix(), ("missing",))[0] != "dir":
                raise ValueError(f"Diretório pai ausente no pacote completo: {name!r}")
    return entries


def pino_alias(name):
    path = "/".join(name.split("/")[:4])
    return path if PINO_ALIAS.fullmatch(path) else None


def fingerprint(entries):
    digest = hashlib.sha256()
    for name in sorted(entries):
        alias = pino_alias(name)
        if alias and alias != name:
            continue
        record = ("pino",) if alias else entries[name]
        row = json.dumps([name, *record], ensure_ascii=False, separators=(",", ":"))
        digest.update((row + "\n").encode("utf-8"))
    return digest.hexdigest()


def build_overlay(directory, full, previous, revision, image):
    before, after = catalog(previous), catalog(full)
    replacements = {name for name in after if after[name] != before.get(name)}
    removed = set(before) - after.keys()
    # A kind change also requires a whiteout before ADD.
    removed.update(name for name in replacements if name in before and before[name][0] != after[name][0])
    if any(pino_alias(name) for name in removed | replacements):
        raise ValueError("Os aliases Linux do Pino mudaram. Use a montagem completa.")

    patch = directory / "app.overlay.tar.gz"
    with tarfile.open(full, "r:gz") as source, tarfile.open(patch, "w:gz", compresslevel=3) as archive:
        for member in source:
            if member.name in replacements:
                if member.isfile():
                    with source.extractfile(member) as stream:
                        archive.addfile(member, stream)
                else:
                    archive.addfile(member)
    if patch.stat().st_size >= full.stat().st_size:
        raise ValueError("O pacote incremental não reduz o tamanho do artefato. Use a montagem completa.")

    lines = [f"FROM crediario-boletos:release-{revision[:12]}", "USER root"]
    files = sorted(name for name in removed if before[name][0] == "file")
    directories = sorted(removed - set(files), key=lambda name: (-name.count("/"), name))
    # Keep a shell-form instruction well below Linux's individual argv size limit.
    for command, names in (("RUN rm -f --", files), ("RUN rmdir --", directories)):
        line = command
        size = len(command)
        for name in names:
            argument = " " + shlex.quote("/" + name)
            length = len(argument.encode("utf-8"))
            if size + length >= 16 * 1024:
                lines.append(line)
                line, size = command, len(command)
            line += argument
            size += length
        if line != command:
            lines.append(line)
    # Coolify's daily Docker cleanup removes every image without this label, even the one in use.
    lines += ["ADD --chown=app:app app.overlay.tar.gz /", "USER app", "LABEL coolify.managed=true"]
    (directory / "Dockerfile").write_text("\n".join(lines) + "\n", encoding="utf-8", newline="\n")
    (directory / ".dockerignore").write_text("*\n!Dockerfile\n!app.overlay.tar.gz\n", encoding="ascii", newline="\n")
    return patch, {"artifactFormat": "overlay-v1", "baseImage": image,
                   "runtimeTreeSha256": fingerprint(after), "fullArtifactSha256": file_sha256(full)}
