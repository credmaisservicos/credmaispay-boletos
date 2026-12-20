from importlib.util import module_from_spec, spec_from_file_location
import io
import json
import shlex
from pathlib import Path
import tarfile
from tempfile import TemporaryDirectory
import unittest


source = Path(__file__).resolve().parents[1] / "deploy" / "release" / "overlay.py"
spec = spec_from_file_location("overlay", source)
overlay = module_from_spec(spec)
spec.loader.exec_module(overlay)

REVISION = "a" * 40
IMAGE = "sha256:" + "b" * 64
LOCKFILE = "c" * 64
BASE_FILES = {
    "app/.next": None,
    "app/.next/BUILD_ID": b"old-build",
    "app/.next/static": None,
    "app/public": None,
    "app/package.json": b"{}",
    "app/server.js": b"listen()",
    "app/public/common.js": bytes(range(256)) * 512,
}


class OverlayTests(unittest.TestCase):
    def setUp(self):
        self.temp = TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.old = self.root / "old.tar.gz"
        self.full = self.root / "app.tar.gz"

    def write(self, path, files):
        with tarfile.open(path, "w:gz") as archive:
            for name, contents in files.items():
                info = tarfile.TarInfo(name)
                if contents is None:
                    info.mode = 0o755
                    info.type = tarfile.DIRTYPE
                    archive.addfile(info)
                else:
                    info.mode = 0o644
                    info.size = len(contents)
                    archive.addfile(info, io.BytesIO(contents))

    def build(self):
        return overlay.build_overlay(self.root, self.full, self.old, REVISION, IMAGE)

    def test_packages_only_changed_files_and_removes_obsolete_paths(self):
        self.write(self.old, BASE_FILES | {"app/.next/static/old": None, "app/.next/static/old/_manifest.js": b"stale"})
        self.write(self.full, BASE_FILES | {"app/.next/BUILD_ID": b"new-build", "app/public/new.js": b"new"})
        patch, manifest = self.build()
        with tarfile.open(patch) as archive:
            self.assertEqual(archive.getnames(), ["app/.next/BUILD_ID", "app/public/new.js"])
            self.assertEqual(archive.extractfile("app/.next/BUILD_ID").read(), b"new-build")
        dockerfile = (self.root / "Dockerfile").read_text()
        self.assertIn("RUN rm -f -- /app/.next/static/old/_manifest.js", dockerfile)
        self.assertIn("RUN rmdir -- /app/.next/static/old", dockerfile)
        self.assertTrue(dockerfile.endswith("LABEL coolify.managed=true\n"))
        self.assertEqual(manifest["baseImage"], IMAGE)
        self.assertEqual(manifest["fullArtifactSha256"], overlay.file_sha256(self.full))
        self.assertEqual(manifest["runtimeTreeSha256"], overlay.fingerprint(overlay.catalog(self.full)))

    def test_replaces_file_directory_transitions(self):
        self.write(self.old, BASE_FILES | {"app/public/old-file": b"old", "app/public/old-dir": None,
                                          "app/public/old-dir/sibling.txt": b"x"})
        self.write(self.full, BASE_FILES | {"app/public/old-file": None, "app/public/old-file/child.txt": b"new",
                                           "app/public/old-dir": b"new"})
        patch, _ = self.build()
        dockerfile = (self.root / "Dockerfile").read_text()
        self.assertIn("RUN rm -f -- /app/public/old-dir/sibling.txt /app/public/old-file", dockerfile)
        self.assertIn("RUN rmdir -- /app/public/old-dir", dockerfile)
        with tarfile.open(patch) as archive:
            self.assertEqual(archive.getnames(), ["app/public/old-file", "app/public/old-file/child.txt", "app/public/old-dir"])

    def test_splits_long_docker_shell_arguments_by_encoded_size(self):
        names = {f"app/.next/static/{'é' * 60}-{index}.js": b"stale" for index in range(1500)}
        self.write(self.old, BASE_FILES | names)
        self.write(self.full, BASE_FILES | {"app/.next/BUILD_ID": b"new-build"})
        self.build()
        lines = (self.root / "Dockerfile").read_text(encoding="utf-8").splitlines()
        removals = [line for line in lines if line.startswith("RUN rm -f -- ")]
        self.assertGreater(len(removals), 1)
        self.assertTrue(all(len(line.encode("utf-8")) < 16 * 1024 for line in removals))
        self.assertEqual(sum(len(shlex.split(line)[4:]) for line in removals), len(names))

    def test_rejects_escape_and_duplicate_entries(self):
        self.write(self.full, BASE_FILES | {"app/public/../escape": b"x"})
        with self.assertRaisesRegex(ValueError, "Entrada inválida"):
            overlay.catalog(self.full)
        duplicate = self.root / "duplicate.tar.gz"
        with tarfile.open(duplicate, "w:gz") as archive:
            archive.addfile(tarfile.TarInfo("app/server.js"), io.BytesIO(b""))
            archive.addfile(tarfile.TarInfo("app/server.js"), io.BytesIO(b""))
        with self.assertRaisesRegex(ValueError, "Entrada inválida"):
            overlay.catalog(duplicate)

    def test_rejects_replacing_linux_alias(self):
        package = "app/.next/node_modules/pino-abcdef"
        files = BASE_FILES | {"app/.next/node_modules": None, package: None}
        self.write(self.old, files | {package + "/pino.js": b"linux"})
        self.write(self.full, files | {package + "/pino.js": b"windows"})
        with self.assertRaisesRegex(ValueError, "aliases Linux"):
            self.build()

    def test_checks_previous_full_artifact_even_for_overlay_releases(self):
        self.write(self.full, BASE_FILES)
        manifest = {
            "commit": REVISION, "dryRun": False, "image": "crediario-boletos:release-" + REVISION[:12],
            "lockfileSha256": LOCKFILE, "fullArtifactSha256": overlay.file_sha256(self.full),
            "artifactSha256": "0" * 64,
        }
        (self.root / "manifest.json").write_text(json.dumps(manifest), encoding="utf-8")
        self.assertEqual(overlay.published_artifact(self.root, REVISION, LOCKFILE), self.full)
        with self.assertRaisesRegex(ValueError, "diverge"):
            overlay.published_artifact(self.root, REVISION, "another-lockfile")
        self.full.write_bytes(b"corrupt")
        with self.assertRaisesRegex(ValueError, "diverge"):
            overlay.published_artifact(self.root, REVISION, LOCKFILE)


if __name__ == "__main__":
    unittest.main()
