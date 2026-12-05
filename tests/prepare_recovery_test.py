import hashlib
import importlib
import io
import json
import os
from pathlib import Path
import subprocess
import sys
import tarfile
import tempfile
import unittest
from unittest.mock import patch


TOOLS = Path(__file__).parents[1] / "deploy/release"
SCRIPT = TOOLS / "prepare_recovery.py"
TOKEN = "synthetic-vision-token"
VISION = "a" * 40
APP = "crediario-boletos:release-fixture"
DB = "supabase/postgres:test"
DB_COMPOSE = "supabase/code/supabase/code/docker-compose.yml"
APP_ENV = f"""APP_URL=https://app.example.invalid
NEXT_PUBLIC_SUPABASE_URL=https://api.example.invalid
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=synthetic-public-key
SUPABASE_SECRET_KEY=synthetic-private-key
CRON_SECRET=synthetic-cron-secret
VISION_URL=http://crediario-vision:8080
VISION_TOKEN={TOKEN}
"""


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def tar(path, files):
    mode = "w:gz" if path.name.endswith(".gz") else "w"
    with tarfile.open(path, mode) as archive:
        for name, payload in files.items():
            data = payload.encode("utf-8")
            member = tarfile.TarInfo(name)
            member.size = len(data)
            archive.addfile(member, io.BytesIO(data))


class PrepareRecoveryTest(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory(prefix="cmp-recovery-test-")
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name).resolve()
        self.snapshot = self.root / "snapshot-20261127_020000"
        self.snapshot.mkdir()
        self.output = self.root / "recovery"
        self.images = self.root / "images.tar"
        self.vision_env = self.root / "vision.env"
        self.vision_env.write_text(f"VISION_TOKEN='{TOKEN}'\n", encoding="utf-8")
        self.app_archive = self.snapshot / "app-config.tar.gz"
        self.supabase_archive = self.snapshot / "supabase-config.tar.gz"
        self.app_files = {
            "docker-compose.yml": "services: {}\n",
            "app.env": APP_ENV,
            "cron.sh": "# synthetic cron\n",
            "backup.sh": "# synthetic backup\n",
            "backup-verify.py": "# synthetic verifier\n",
        }
        tar(self.app_archive, self.app_files)
        tar(self.supabase_archive, {"./" + DB_COMPOSE: "services: {}\n"})
        (self.snapshot / "supabase-containers.json").write_text(json.dumps([{
            "Name": "/crediario_supabase-db-1",
            "Config": {
                "Image": DB,
                "Labels": {"com.docker.compose.project.config_files": "/etc/easypanel/projects/crediario/" + DB_COMPOSE},
            },
        }]), encoding="utf-8")
        for name in ("database.dump", "cluster.sql.gz", "storage.tar.gz", "storage-layout.json",
                     "postgres-config.tar.gz", "crediario-traefik.yaml"):
            (self.snapshot / name).write_text("synthetic backup bytes\n", encoding="utf-8")
        self.write_checksums()
        (self.snapshot / "COMPLETE").write_text("completed_at=2026-11-27T02:00:00Z\nrestore=ok\n", encoding="utf-8")
        manifest = [{"RepoTags": [APP, DB, f"ghcr.io/credmaisservicos/credmaispay-vision:{VISION}"]}]
        tar(self.images, {"manifest.json": json.dumps(manifest)})

    def write_checksums(self):
        files = sorted(self.snapshot.iterdir())
        (self.snapshot / "SHA256SUMS").write_text(
            "".join(f"{digest(p)}  {p.name}\n" for p in files if p.name not in {"SHA256SUMS", "COMPLETE"}),
            encoding="ascii",
        )

    def args(self):
        return ["--snapshot", str(self.snapshot), "--images", str(self.images), "--images-sha256", digest(self.images),
                "--app-image", APP, "--vision-tag", VISION, "--vision-env", str(self.vision_env), "--output", str(self.output)]

    def run_stager(self, *extra):
        result = subprocess.run([sys.executable, SCRIPT, *self.args(), *extra], capture_output=True, text=True, timeout=15)
        self.assertNotIn(TOKEN, result.stdout + result.stderr)
        self.assertNotIn("synthetic-private-key", result.stdout + result.stderr)
        return result

    def test_two_runs_reuse_the_same_verified_private_layout(self):
        first = self.run_stager()
        self.assertEqual(first.returncode, 0, first.stderr)
        first_state = {str(p.relative_to(self.output)): (digest(p), p.stat().st_mtime_ns) for p in self.output.rglob("*") if p.is_file()}
        second = self.run_stager()
        self.assertEqual(second.returncode, 0, second.stderr)
        self.assertIn("already prepared", second.stdout)
        self.assertEqual(first_state, {str(p.relative_to(self.output)): (digest(p), p.stat().st_mtime_ns) for p in self.output.rglob("*") if p.is_file()})
        self.assertEqual((self.output / "app/app.env").read_text(encoding="utf-8"), APP_ENV)
        self.assertEqual((self.output / "vision/.env").read_text(encoding="ascii"), f"VISION_TAG={VISION}\n")
        inventory = json.loads((self.output / "inventory.json").read_text(encoding="utf-8"))
        self.assertEqual(inventory["supabaseCompose"], [[DB_COMPOSE]])
        self.assertEqual(inventory["images"], sorted([APP, DB, f"ghcr.io/credmaisservicos/credmaispay-vision:{VISION}"]))
        if os.name == "posix":
            self.assertEqual(self.output.stat().st_mode & 0o777, 0o700)
            self.assertEqual((self.output / "app/app.env").stat().st_mode & 0o777, 0o600)
            self.assertEqual((self.output / "app/cron.sh").stat().st_mode & 0o777, 0o700)

    def test_missing_key_fails_without_publishing_workspace(self):
        self.app_files["app.env"] = APP_ENV.replace("CRON_SECRET=synthetic-cron-secret\n", "CRON_SECRET= # fill in later\n")
        tar(self.app_archive, self.app_files)
        self.write_checksums()
        result = self.run_stager()
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("CRON_SECRET", result.stderr)
        self.assertFalse(self.output.exists())

    def test_coolify_inventory_requires_saved_compose_and_env_sources(self):
        service_uuid = "g4qjjcw8brfjf5sfinmjmzzq"
        compose_path = f"/data/coolify/services/{service_uuid}/docker-compose.yml"
        (self.snapshot / "supabase-containers.json").write_text(json.dumps([{
            "Name": "/db-g4qjjcw8brfjf5sfinmjmzzq",
            "Config": {
                "Image": DB,
                "Labels": {
                    "com.docker.compose.project.config_files": compose_path,
                    "coolify.serviceUuid": service_uuid,
                    "coolify.service.subName": "db",
                },
            },
        }]), encoding="utf-8")
        coolify_compose = json.dumps({"services": {"db": {"env_file": [
            "/opt/coolify-migration/crediario/crediario_supabase/db.env"
        ]}}})
        tar(self.supabase_archive, {
            "./" + DB_COMPOSE: "services: {}\n",
            "./supabase/code/supabase/code/docker-compose.override.yml": "services: {}\n",
            "coolify-migration/compose.json": coolify_compose,
            "coolify-migration/db.env": "POSTGRES_PASSWORD=synthetic-secret\n",
        })
        self.write_checksums()
        result = self.run_stager()
        self.assertEqual(result.returncode, 0, result.stderr)
        inventory = json.loads((self.output / "inventory.json").read_text(encoding="utf-8"))
        self.assertEqual(inventory["supabaseCompose"], [
            [DB_COMPOSE, "supabase/code/supabase/code/docker-compose.override.yml"]
        ])

        tar(self.supabase_archive, {
            "./" + DB_COMPOSE: "services: {}\n",
            "./supabase/code/supabase/code/docker-compose.override.yml": "services: {}\n",
            "coolify-migration/compose.json": coolify_compose,
        })
        self.write_checksums()
        missing_env = self.run_stager("--output", str(self.root / "missing-env"))
        self.assertNotEqual(missing_env.returncode, 0)
        self.assertIn("environment file", missing_env.stderr)
        self.assertFalse((self.root / "missing-env").exists())

    def test_mismatched_vision_env_leaves_no_workspace_and_empty_offsite_config_is_allowed(self):
        self.vision_env.write_text("VISION_TOKEN=wrong-synthetic-token\n", encoding="utf-8")
        result = self.run_stager()
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("VISION_TOKEN differs", result.stderr)
        self.assertNotIn("wrong-synthetic-token", result.stderr)
        self.assertFalse(self.output.exists())
        self.vision_env.write_text(f"VISION_TOKEN={TOKEN}\n", encoding="utf-8")
        self.app_files["backup.env"] = ""
        tar(self.app_archive, self.app_files)
        self.write_checksums()
        valid = self.run_stager()
        self.assertEqual(valid.returncode, 0, valid.stderr)
        self.assertEqual((self.output / "app/backup.env").read_bytes(), b"")

    def test_missing_compose_dependency_and_wrong_image_are_detected(self):
        tar(self.supabase_archive, {"./unrelated.yml": "synthetic\n"})
        self.write_checksums()
        result = self.run_stager()
        self.assertNotEqual(result.returncode, 0)
        self.assertIn(DB_COMPOSE, result.stderr)
        self.assertFalse(self.output.exists())
        tar(self.supabase_archive, {"./" + DB_COMPOSE: "services: {}\n"})
        self.write_checksums()
        tar(self.images, {"manifest.json": json.dumps([{"RepoTags": [APP, DB]}])})
        result = self.run_stager()
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("matches no approved image", result.stderr)
        self.assertFalse(self.output.exists())

    def test_bad_snapshot_and_changed_output_remain_untouched(self):
        first = self.run_stager()
        self.assertEqual(first.returncode, 0, first.stderr)
        side = self.output / "operator-review.txt"
        side.write_text("operator reviewed\n", encoding="utf-8")
        result = self.run_stager()
        self.assertNotEqual(result.returncode, 0)
        self.assertEqual(side.read_text(encoding="utf-8"), "operator reviewed\n")
        (self.snapshot / "database.dump").write_text("changed bytes\n", encoding="utf-8")
        result = self.run_stager("--output", str(self.root / "failed-checksum"))
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("checksum", result.stderr)
        self.assertFalse((self.root / "failed-checksum").exists())

    def test_copy_failure_leaves_no_published_or_temporary_workspace(self):
        with patch.object(sys, "path", [str(TOOLS), *sys.path]):
            recovery = importlib.import_module("prepare_recovery")
        copy = recovery.shutil.copyfile
        attempts = []

        def fail_after_one(source, destination):
            attempts.append(source)
            if len(attempts) > 1:
                raise OSError("synthetic disk full")
            return copy(source, destination)

        with patch.object(recovery.shutil, "copyfile", side_effect=fail_after_one):
            with self.assertRaisesRegex(OSError, "synthetic disk full"):
                recovery.prepare(recovery.parse_args(self.args()))
        self.assertEqual(len(attempts), 2)
        self.assertFalse(self.output.exists())
        self.assertEqual(list(self.root.glob(".recovery-*")), [])
