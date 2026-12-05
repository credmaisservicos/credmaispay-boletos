"""Verify and stage a private CredMaisPay recovery workspace from offline artifacts."""

import argparse
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import re
import shutil
import sys
import tarfile
import tempfile

from prepare import sha256


SNAPSHOT_FILES = {
    "database.dump", "cluster.sql.gz", "storage.tar.gz", "storage-layout.json", "app-config.tar.gz",
    "supabase-config.tar.gz", "postgres-config.tar.gz", "supabase-containers.json", "crediario-traefik.yaml",
}
APP_FILES = {"app.env", "docker-compose.yml", "cron.sh", "backup.sh", "backup-verify.py"}
COOLIFY_APP_FILES = {"compose.json"}
APP_ENV_KEYS = {
    "APP_URL", "NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "SUPABASE_SECRET_KEY",
    "CRON_SECRET", "VISION_URL", "VISION_TOKEN",
}
PROJECT = PurePosixPath("/etc/easypanel/projects/crediario")
COOLIFY_SUPABASE_SERVICE_UUID = "g4qjjcw8brfjf5sfinmjmzzq"
COOLIFY_SUPABASE_COMPOSE = PurePosixPath(
    f"/data/coolify/services/{COOLIFY_SUPABASE_SERVICE_UUID}/docker-compose.yml"
)
EASYPANEL_SUPABASE_COMPOSE = [
    "supabase/code/supabase/code/docker-compose.yml",
    "supabase/code/supabase/code/docker-compose.override.yml",
]
VISION_IMAGE = "ghcr.io/credmaisservicos/credmaispay-vision"
MAX_METADATA = 16 * 1024 * 1024


def parse_args(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--snapshot", type=Path, required=True)
    parser.add_argument("--images", type=Path, required=True, help="approved Docker image save archive")
    parser.add_argument("--images-sha256", required=True, help="SHA-256 from the validated image export receipt")
    parser.add_argument("--app-image", required=True, help="app tag from the validated release receipt")
    parser.add_argument("--vision-tag", required=True, help="full commit SHA from the validated worker receipt")
    parser.add_argument("--vision-env", type=Path, required=True, help="offline copy of the private Vision env file")
    parser.add_argument("--output", type=Path, required=True, help="new private workspace, inside an existing directory")
    return parser.parse_args(argv)


def file_required(path):
    if not path.is_file() or path.is_symlink():
        raise ValueError(f"missing regular file: {path.name}")
    return path


def read_limited(stream, label, allow_empty=False):
    data = stream.read(MAX_METADATA + 1)
    if (not data and not allow_empty) or len(data) > MAX_METADATA:
        raise ValueError(f"invalid metadata size: {label}")
    return data


def read_small(path):
    with file_required(path).open("rb") as stream:
        return read_limited(stream, path.name)


def decode(data, label):
    try:
        return data.decode("utf-8-sig")
    except UnicodeError:
        raise ValueError(f"invalid UTF-8: {label}") from None


def read_json(data, label):
    try:
        return json.loads(decode(data, label))
    except json.JSONDecodeError:
        raise ValueError(f"invalid JSON: {label}") from None


def env_values(data, keys, label):
    values = {}
    for line in decode(data, label).splitlines():
        key, _, raw = line.strip().removeprefix("export ").partition("=")
        key = key.strip()
        if key not in keys:
            continue
        unquoted = re.split(r"\s+#", raw, maxsplit=1)[0].strip()
        raw = raw.strip()
        quoted = re.fullmatch(r"""(['"])(.*?)\1(?:\s*#.*)?""", raw) if raw.startswith(("'", '"')) else None
        value = quoted[2] if quoted else unquoted
        if (raw.startswith(("'", '"')) and not quoted) or not value or re.search(r"\$\{", value) or key in values:
            raise ValueError(f"invalid or repeated {key} in {label}")
        values[key] = value
    missing = keys - values.keys()
    if missing:
        raise ValueError(f"missing {', '.join(sorted(missing))} in {label}")
    return values


def snapshot_checksums(snapshot):
    marker = read_small(snapshot / "COMPLETE")
    restores = [line for line in decode(marker, "COMPLETE").splitlines() if line.startswith("restore=")]
    if restores != ["restore=ok"]:
        raise ValueError("snapshot has no successful restore marker")
    sums = read_small(snapshot / "SHA256SUMS")
    checksums = {}
    for line in decode(sums, "SHA256SUMS").splitlines():
        match = re.fullmatch(r"([a-f0-9]{64})  ([A-Za-z0-9._-]+)", line)
        if not match or match[2] not in SNAPSHOT_FILES or match[2] in checksums:
            raise ValueError("invalid backup SHA256SUMS")
        checksums[match[2]] = match[1]
    if checksums.keys() != SNAPSHOT_FILES:
        raise ValueError("incomplete backup SHA256SUMS")
    for name, checksum in checksums.items():
        if sha256(file_required(snapshot / name)) != checksum:
            raise ValueError(f"snapshot checksum mismatch: {name}")
    return checksums, marker, sums


def app_config(archive_path):
    files = {}
    with tarfile.open(archive_path, "r:*") as archive:
        for member in archive:
            name = member.name
            if not member.isfile() or name not in APP_FILES | COOLIFY_APP_FILES | {"backup.env", "backup-offsite.py"} or name in files:
                raise ValueError("invalid member in app-config.tar.gz")
            with archive.extractfile(member) as stream:
                files[name] = read_limited(stream, name, allow_empty=name == "backup.env")
    if APP_FILES - files.keys():
        raise ValueError(f"missing {', '.join(sorted(APP_FILES - files.keys()))} in app-config.tar.gz")
    return files


def supabase_inventory(snapshot):
    records = read_json(read_small(snapshot / "supabase-containers.json"), "supabase-containers.json")
    if not isinstance(records, list) or not any(
        isinstance(record, dict)
        and (
            record.get("Name") == "/crediario_supabase-db-1"
            or (
                isinstance(record.get("Config"), dict)
                and isinstance(record["Config"].get("Labels"), dict)
                and record["Config"]["Labels"].get("coolify.serviceUuid") == COOLIFY_SUPABASE_SERVICE_UUID
                and record["Config"]["Labels"].get("coolify.service.subName") == "db"
            )
        )
        for record in records
    ):
        raise ValueError("snapshot lacks the Supabase database container inventory")
    images, compose_sets = set(), []
    for record in records:
        config = record.get("Config") if isinstance(record, dict) else None
        labels = config.get("Labels") if isinstance(config, dict) else None
        paths = labels.get("com.docker.compose.project.config_files") if isinstance(labels, dict) else None
        image = config.get("Image") if isinstance(config, dict) else None
        if not isinstance(paths, str) or not isinstance(image, str) or not image:
            raise ValueError("Supabase inventory lacks image or Compose labels")
        if labels.get("coolify.serviceUuid") == COOLIFY_SUPABASE_SERVICE_UUID:
            if paths != str(COOLIFY_SUPABASE_COMPOSE):
                raise ValueError("Coolify Supabase container points to an unexpected Compose file")
            relatives = EASYPANEL_SUPABASE_COMPOSE
            if relatives not in compose_sets:
                compose_sets.append(relatives)
            images.add(image)
            continue
        relatives = []
        for path in map(PurePosixPath, (item.strip() for item in paths.split(","))):
            if PROJECT not in path.parents or ".." in path.parts:
                raise ValueError("Supabase Compose label points outside the backed-up project")
            relatives.append(str(path.relative_to(PROJECT)))
        if relatives not in compose_sets:
            compose_sets.append(relatives)
        images.add(image)
    with tarfile.open(snapshot / "supabase-config.tar.gz", "r:*") as archive:
        members = archive.getmembers()
        for name in sorted({path for paths in compose_sets for path in paths}):
            matches = [member for member in members if str(PurePosixPath(member.name)) == name]
            if len(matches) != 1 or not matches[0].isfile() or matches[0].size == 0:
                raise ValueError(f"missing regular Supabase Compose file: {name}")
        if any(
            isinstance(record, dict)
            and isinstance(record.get("Config"), dict)
            and isinstance(record["Config"].get("Labels"), dict)
            and record["Config"]["Labels"].get("coolify.serviceUuid") == COOLIFY_SUPABASE_SERVICE_UUID
            for record in records
        ):
            source = [member for member in members if member.name == "coolify-migration/compose.json"]
            if len(source) != 1 or not source[0].isfile():
                raise ValueError("snapshot lacks the Coolify Supabase Compose source")
            with archive.extractfile(source[0]) as stream:
                compose = read_json(read_limited(stream, "Coolify Compose source"), "Coolify Compose source")
            for service in compose.get("services", {}).values():
                for item in service.get("env_file", []):
                    path = item if isinstance(item, str) else item.get("path", "")
                    expected = f"coolify-migration/{PurePosixPath(path).name}"
                    if not path.startswith("/opt/coolify-migration/crediario/crediario_supabase/") or not any(
                        member.name == expected and member.isfile() for member in members
                    ):
                        raise ValueError("snapshot lacks a Coolify service environment file")
    return images, compose_sets


def image_tags(archive_path):
    with tarfile.open(archive_path, "r:*") as archive:
        manifests = [member for member in archive if member.name == "manifest.json"]
        if len(manifests) != 1 or not manifests[0].isfile():
            raise ValueError("invalid Docker save manifest")
        with archive.extractfile(manifests[0]) as stream:
            manifest = read_json(read_limited(stream, "Docker save manifest"), "Docker save manifest")
    if not isinstance(manifest, list):
        raise ValueError("invalid Docker save manifest")
    tags = set()
    for item in manifest:
        if not isinstance(item, dict) or "RepoTags" not in item:
            raise ValueError("invalid Docker save image tags")
        names = item["RepoTags"]
        if names is None:
            continue
        if not isinstance(names, list) or any(not isinstance(name, str) for name in names):
            raise ValueError("invalid Docker save image tags")
        tags.update(names)
    return tags


def checked_tree(root, checksums):
    if root.is_symlink() or not root.is_dir():
        raise ValueError("destination exists outside a recovery workspace")
    entries = list(root.rglob("*"))
    directories = {parent.as_posix() for name in checksums for parent in PurePosixPath(name).parents if parent.parts}
    if {p.relative_to(root).as_posix() for p in entries} != checksums.keys() | directories:
        raise ValueError("workspace differs from verified inventory")
    for path in (root, *entries):
        name = path.relative_to(root).as_posix()
        if path.resolve() != path or path.is_symlink() or (os.name == "posix" and path.stat().st_mode & 0o077):
            raise ValueError("workspace paths and permissions must be private")
        if name in checksums and sha256(file_required(path)) != checksums[name]:
            raise ValueError("workspace differs from verified inventory")
        if name not in checksums and not path.is_dir():
            raise ValueError("workspace differs from verified inventory")


def prepare(args):
    snapshot = args.snapshot.absolute()
    output = args.output.absolute()
    if not snapshot.is_dir() or snapshot.resolve() != snapshot or not output.parent.is_dir() or output.parent.resolve() != output.parent:
        raise ValueError("use canonical snapshot and destination parent directories")
    if snapshot == output or snapshot in output.parents or output in snapshot.parents:
        raise ValueError("snapshot and recovery workspace must be separate")
    if not re.fullmatch(r"[a-f0-9]{64}", args.images_sha256) or not re.fullmatch(r"[a-f0-9]{40}", args.vision_tag):
        raise ValueError("use the image export SHA-256 and full Vision commit SHA from the release receipts")
    checksums, marker, sums = snapshot_checksums(snapshot)
    app = app_config(snapshot / "app-config.tar.gz")
    vision_env = read_small(args.vision_env)
    if env_values(app["app.env"], APP_ENV_KEYS, "app.env")["VISION_TOKEN"] != env_values(
        vision_env, {"VISION_TOKEN"}, "vision.env"
    )["VISION_TOKEN"]:
        raise ValueError("VISION_TOKEN differs between app.env and vision.env")
    required_images, compose_sets = supabase_inventory(snapshot)
    required_images |= {args.app_image, f"{VISION_IMAGE}:{args.vision_tag}"}
    images = file_required(args.images)
    if sha256(images) != args.images_sha256:
        raise ValueError("image export checksum mismatch")
    if required_images - image_tags(images):
        raise ValueError("at least one required tag matches no approved image in the export")
    static_files = {
        **{f"app/{name}": data for name, data in app.items()},
        "snapshot/COMPLETE": marker,
        "snapshot/SHA256SUMS": sums,
        "vision/.env": f"VISION_TAG={args.vision_tag}\n".encode("ascii"),
        "vision/vision.env": vision_env,
        "vision/docker-compose.yml": read_small(Path(__file__).parent.parent / "vision/docker-compose.yml"),
        "inventory.json": (json.dumps({
            "snapshot": snapshot.name, "imageArchiveSha256": args.images_sha256,
            "images": sorted(required_images), "supabaseCompose": compose_sets,
        }, indent=2) + "\n").encode("utf-8"),
    }
    copies = {f"snapshot/{name}": snapshot / name for name in checksums}
    copies["images.tar"] = images
    expected = {
        **{f"snapshot/{name}": checksum for name, checksum in checksums.items()},
        **{name: hashlib.sha256(data).hexdigest() for name, data in static_files.items()},
        "images.tar": args.images_sha256,
    }
    if output.exists() or output.is_symlink():
        checked_tree(output, expected)
        return "already prepared"
    with tempfile.TemporaryDirectory(dir=output.parent, prefix=".recovery-") as temporary:
        staging = Path(temporary) / "workspace"
        staging.mkdir(mode=0o700)
        for folder in ("snapshot", "app", "vision"):
            (staging / folder).mkdir(mode=0o700)
        for name, source in copies.items():
            target = staging / name
            shutil.copyfile(source, target)
            target.chmod(0o600)
        for name, data in static_files.items():
            target = staging / name
            target.write_bytes(data)
            target.chmod(0o700 if target.suffix == ".sh" else 0o600)
        checked_tree(staging, expected)
        if output.exists() or output.is_symlink():
            checked_tree(output, expected)
            return "already prepared"
        staging.rename(output)
    return "prepared"


if __name__ == "__main__":
    try:
        print(prepare(parse_args()))
    except (OSError, ValueError, tarfile.TarError, KeyError) as error:
        print(f"recovery preflight: {error}", file=sys.stderr)
        raise SystemExit(1) from None
