#!/usr/bin/env python3
"""Save or reconstruct a Docker OCI rollback archive using a retained full archive."""
import hashlib
import io
import json
import os
from pathlib import Path
import re
import sys
import tarfile
import tempfile
import zipfile
from contextlib import contextmanager

BLOB = re.compile(r"blobs/sha256/([a-f0-9]{64})")
BASIS = re.compile(r"[a-f0-9]{12}/rollback-image-([a-f0-9]{64})\.tar\.gz")
TAG = re.compile(r"crediario-boletos:(?:staging-)?rollback-pre-[a-f0-9]{12}")
METADATA = {"index.json", "manifest.json", "oci-layout", "repositories"}
DIRECTORIES = {"blobs", "blobs/sha256"}
RECORD = "credmais-rollback.json"
METADATA_LIMIT = 1024 * 1024


def require(condition, message):
    if not condition:
        raise ValueError(message)


def digest(stream):
    value = hashlib.file_digest(stream, "sha256").hexdigest()
    stream.seek(0)
    return value


def plain_file(path):
    require(path.is_file() and path.resolve() == path, f"Invalid rollback file {path.name}")
    return path


@contextmanager
def verified_file(path, expected=None):
    tokens = plain_file(path.with_name(path.name + ".sha256")).read_text(encoding="ascii").split()
    require(len(tokens) == 2 and tokens[1] == path.name and re.fullmatch("[a-f0-9]{64}", tokens[0]),
            f"Invalid checksum for {path.name}")
    require(expected is None or tokens[0] == expected, f"Pinned checksum changed for {path.name}")
    with plain_file(path).open("rb") as stream:
        require(digest(stream) == tokens[0], f"Checksum differs for {path.name}")
        yield stream, tokens[0]


def entries(stream, mode):
    with tarfile.open(fileobj=stream, mode=mode) as archive:
        seen = set()
        for item in archive:
            name = item.name.removeprefix("./").rstrip("/")
            if item.isdir() and name in DIRECTORIES:
                continue
            require(item.isfile() and (name in METADATA or BLOB.fullmatch(name)),
                    f"Unexpected OCI entry {name}")
            require(name not in seen, f"Duplicate OCI entry {name}")
            seen.add(name)
            if name in METADATA:
                require(item.size <= METADATA_LIMIT, f"Unexpected size for {name}")
            with archive.extractfile(item) as data:
                yield name, item.size, data


def validate_image(image, sizes, metadata):
    require({"index.json", "manifest.json", "oci-layout"} <= metadata.keys(), "Missing OCI metadata")
    require(json.loads(metadata["oci-layout"])["imageLayoutVersion"] == "1.0.0", "Invalid OCI layout")
    [top] = json.loads(metadata["index.json"])["manifests"]
    require(top["digest"] == image, "Archive has the wrong OCI image ID")
    require(sizes.get("blobs/sha256/" + image.removeprefix("sha256:")) == top["size"],
            "Archive is missing the OCI image descriptor")
    [manifest] = json.loads(metadata["manifest.json"])
    refs = [manifest["Config"], *manifest["Layers"]]
    require(all(BLOB.fullmatch(path) and path in sizes for path in refs), "Missing image config or layer")
    [tag] = manifest["RepoTags"]
    require(TAG.fullmatch(tag), "Unexpected rollback tag")
    annotations = top.get("annotations", {})
    require(annotations.get("io.containerd.image.name", "docker.io/library/" + tag) == "docker.io/library/" + tag
            and annotations.get("org.opencontainers.image.ref.name", tag.split(":")[1]) == tag.split(":")[1],
            "OCI tag does not match the rollback tag")
    if "repositories" in metadata:
        for repository, tags in json.loads(metadata["repositories"]).items():
            require(all(repository + ":" + name == tag for name in tags), "Unexpected repository tag")


def validate_graph(image, sizes, descriptors, metadata):
    pending = ["blobs/sha256/" + image.removeprefix("sha256:")]
    visited, manifests = set(), set()

    def reference(value):
        require(isinstance(value, dict) and re.fullmatch(r"sha256:[a-f0-9]{64}", value.get("digest", "")),
                "Invalid OCI reference")
        name = "blobs/sha256/" + value["digest"][7:]
        require(type(value.get("size")) is int and sizes.get(name) == value["size"],
                f"Missing or incorrectly sized OCI reference {name}")
        return name

    while pending:
        name = pending.pop()
        if name in visited:
            continue
        visited.add(name)
        descriptor = descriptors.get(name)
        require(isinstance(descriptor, dict) and descriptor.get("schemaVersion") == 2,
                f"Invalid OCI descriptor {name}")
        if "manifests" in descriptor:
            require(isinstance(descriptor["manifests"], list) and descriptor["manifests"], "Empty OCI image index")
            pending.extend(reference(item) for item in descriptor["manifests"])
        else:
            require(isinstance(descriptor.get("layers"), list), "Invalid OCI image manifest")
            config = reference(descriptor.get("config"))
            layers = tuple(reference(item) for item in descriptor["layers"])
            manifests.add((config, layers))
    [docker] = json.loads(metadata["manifest.json"])
    require((docker["Config"], tuple(docker["Layers"])) in manifests, "Docker and OCI image manifests differ")


class CheckedBlob:
    def __init__(self, source, name, size):
        self.source = source
        self.expected = BLOB.fullmatch(name)[1]
        self.size = size
        self.count = 0
        self.hash = hashlib.sha256()
        self.header = bytearray() if size <= METADATA_LIMIT else None

    def read(self, count):
        chunk = self.source.read(count)
        self.hash.update(chunk)
        if self.header is not None:
            if self.count == 0 and not chunk.lstrip().startswith(b"{"):
                self.header = None
            else:
                self.header.extend(chunk)
        self.count += len(chunk)
        return chunk

    def finish(self):
        require(self.count == self.size and self.hash.hexdigest() == self.expected,
                f"Incorrect contents for blob {self.expected}")
        if self.header:
            try:
                return json.loads(self.header)
            except (UnicodeError, ValueError):
                pass
        return None


def consume(blob, destination=None):
    while chunk := blob.read(1024 * 1024):
        if destination is not None:
            destination.write(chunk)
    return blob.finish()


def basis_file(root, relative):
    match = BASIS.fullmatch(relative)
    require(match is not None, "Invalid rollback basis location")
    return plain_file(root / relative), "sha256:" + match[1]


def catalog_basis(stream, image):
    sizes, metadata = {}, {}
    for name, size, data in entries(stream, "r|gz"):
        if BLOB.fullmatch(name):
            sizes[name] = size
        else:
            metadata[name] = data.read()
    validate_image(image, sizes, metadata)
    return sizes


def create(release, image, output, stdin):
    relative = plain_file(release.parent / "rollback-basis.txt").read_text(encoding="ascii").strip()
    basis, basis_image = basis_file(release.parent, relative)
    with verified_file(basis) as (stream, checksum):
        shared = catalog_basis(stream, basis_image)
    require(not output.exists() and not output.is_symlink(), "Compact rollback already exists")
    with tempfile.TemporaryDirectory(prefix=".rollback-", dir=release) as scratch:
        directory = Path(scratch) / "archive"
        directory.mkdir()
        package = directory / "unique.zip"
        sizes, metadata, common, descriptors = {}, {}, {}, {}
        with zipfile.ZipFile(package, "x") as unique:
            for name, size, data in entries(stdin, "r|"):
                if name in METADATA:
                    metadata[name] = data.read()
                    unique.writestr(name, metadata[name])
                    continue
                sizes[name] = size
                blob = CheckedBlob(data, name, size)
                if name in shared:
                    require(shared[name] == size, f"Incorrect size for shared blob {name}")
                    common[name] = size
                    descriptor = consume(blob)
                else:
                    with unique.open(name, "w", force_zip64=True) as destination:
                        descriptor = consume(blob, destination)
                if isinstance(descriptor, dict):
                    descriptors[name] = descriptor
            validate_image(image, sizes, metadata)
            validate_graph(image, sizes, descriptors, metadata)
            require(common, "Rollback image and basis have no shared blobs")
            unique.writestr(RECORD, json.dumps({"image": image, "basis": relative, "basisSha256": checksum,
                                                  "shared": common}, sort_keys=True))
        with package.open("r+b") as stream:
            archive_sha = digest(stream)
            os.fsync(stream.fileno())
        with package.with_name("unique.zip.sha256").open("x", encoding="ascii") as stream:
            stream.write(f"{archive_sha}  unique.zip\n")
            stream.flush()
            os.fsync(stream.fileno())
        sync_directory(directory)
        directory.rename(output)
        sync_directory(release)


def sync_directory(path):
    if os.name != "nt":
        fd = os.open(path, os.O_RDONLY | os.O_DIRECTORY)
        try:
            os.fsync(fd)
        finally:
            os.close(fd)


def add_blob(tar, name, size, data):
    item = tarfile.TarInfo(name)
    item.size = size
    blob = CheckedBlob(data, name, size)
    tar.addfile(item, blob)
    return blob.finish()


def restore(release, image, archive, stdout):
    with verified_file(archive / "unique.zip") as (stream, _), zipfile.ZipFile(stream) as package:
        metadata, local, descriptors = {}, {}, {}
        names = package.namelist()
        require(len(names) == len(set(names)) and RECORD in names, "Invalid compact rollback index")
        for item in package.infolist():
            if item.filename in METADATA or item.filename == RECORD:
                require(item.file_size <= METADATA_LIMIT, "Oversized compact rollback metadata")
                metadata[item.filename] = package.read(item)
            else:
                require(BLOB.fullmatch(item.filename), "Invalid compact rollback blob name")
                local[item.filename] = item.file_size
        record = json.loads(metadata.pop(RECORD))
        shared = record["shared"]
        require(record["image"] == image and isinstance(shared, dict) and bool(shared)
                and all(BLOB.fullmatch(key) and type(size) is int and size >= 0 for key, size in shared.items())
                and not shared.keys() & local.keys(), "Invalid compact rollback mapping")
        sizes = shared | local
        validate_image(image, sizes, metadata)
        basis, _ = basis_file(release.parent, record["basis"])
        with verified_file(basis, record["basisSha256"]) as (source, _), tarfile.open(fileobj=stdout, mode="w|") as out:
            for name in sorted(DIRECTORIES):
                directory = tarfile.TarInfo(name)
                directory.type = tarfile.DIRTYPE
                directory.mode = 0o755
                out.addfile(directory)
            restored = set()
            for name, size, data in entries(source, "r|gz"):
                if name in shared:
                    require(shared[name] == size, f"Shared blob size changed for {name}")
                    descriptor = add_blob(out, name, size, data)
                    if isinstance(descriptor, dict):
                        descriptors[name] = descriptor
                    restored.add(name)
            require(restored == shared.keys(), "Rollback basis misses a shared blob")
            for name, size in local.items():
                with package.open(name) as blob:
                    descriptor = add_blob(out, name, size, blob)
                    if isinstance(descriptor, dict):
                        descriptors[name] = descriptor
            validate_graph(image, sizes, descriptors, metadata)
            for name, data in metadata.items():
                item = tarfile.TarInfo(name)
                item.size = len(data)
                out.addfile(item, io.BytesIO(data))


def main():
    command, directory, image = sys.argv[1:]
    require(command in {"create", "restore"} and re.fullmatch(r"sha256:[0-9a-f]{64}", image),
            "Expected create|restore RELEASE sha256:IMAGE")
    release = Path(directory).resolve(strict=True)
    archive = release / ("rollback-image-" + image.removeprefix("sha256:") + ".oci")
    if command == "create":
        create(release, image, archive, sys.stdin.buffer)
    else:
        restore(release, image, archive, sys.stdout.buffer)


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, TypeError, KeyError, tarfile.TarError, zipfile.BadZipFile) as error:
        sys.exit(f"Rollback OCI: {error}")
