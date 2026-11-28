import gzip
import hashlib
import io
import json
from pathlib import Path
import subprocess
import sys
import tarfile
import tempfile
import unittest
import zipfile

SCRIPT = Path(__file__).parents[1] / "deploy/release/rollback_oci.py"


def blob(data):
    return f"blobs/sha256/{hashlib.sha256(data).hexdigest()}"


def fixture(layer):
    common, config = b"retained Linux layer" * 200, b"Linux configuration"
    def ref(data):
        return {"digest": blob(data).removeprefix("blobs/").replace("/", ":"), "size": len(data)}
    descriptor = json.dumps({"schemaVersion": 2, "config": ref(config), "layers": [ref(common), ref(layer)]}).encode()
    image = "sha256:" + blob(descriptor).rsplit("/", 1)[1]
    files = {blob(data): data for data in (common, layer, config, descriptor)}
    files.update({
        "index.json": json.dumps({"manifests": [{"digest": image, "size": len(descriptor)}]}).encode(),
        "manifest.json": json.dumps([{"Config": blob(config), "Layers": [blob(common), blob(layer)],
            "RepoTags": ["crediario-boletos:staging-rollback-pre-aaaaaaaaaaaa"]}]).encode(),
        "oci-layout": b'{"imageLayoutVersion":"1.0.0"}',
    })
    return image, files


def tar_bytes(files):
    stream = io.BytesIO()
    with tarfile.open(fileobj=stream, mode="w") as archive:
        for name, data in files.items():
            member = tarfile.TarInfo(name)
            member.size = len(data)
            archive.addfile(member, io.BytesIO(data))
    return stream.getvalue()


def sign(path):
    value = hashlib.sha256(path.read_bytes()).hexdigest()
    path.with_name(path.name + ".sha256").write_text(f"{value}  {path.name}\n", encoding="ascii")


class CompactRollbackTest(unittest.TestCase):
    def setUp(self):
        scratch = tempfile.TemporaryDirectory(prefix="credmais-rollback-test-")
        self.addCleanup(scratch.cleanup)
        self.root = Path(scratch.name).resolve()
        self.release = self.root / "bbbbbbbbbbbb"
        self.release.mkdir()
        base_id, base = fixture(b"previous application")
        self.basis = self.root / "aaaaaaaaaaaa" / ("rollback-image-" + base_id[7:] + ".tar.gz")
        self.basis.parent.mkdir()
        self.basis.write_bytes(gzip.compress(tar_bytes(base)))
        sign(self.basis)
        self.pointer = self.root / "rollback-basis.txt"
        self.pointer.write_text(self.basis.relative_to(self.root).as_posix(), encoding="ascii")
        self.image, self.files = fixture(b"application to recover")
        self.package = self.release / ("rollback-image-" + self.image[7:] + ".oci") / "unique.zip"

    def call(self, command, data=None):
        return subprocess.run([sys.executable, "-I", str(SCRIPT), command, str(self.release), self.image],
                              input=data, capture_output=True, check=False)

    def capture(self):
        result = self.call("create", tar_bytes(self.files))
        self.assertEqual(result.returncode, 0, result.stderr)

    def test_reconstructs_exact_members_without_copying_shared_layers(self):
        self.capture()
        with zipfile.ZipFile(self.package) as archive:
            record = json.loads(archive.read("credmais-rollback.json"))
            self.assertEqual(len(record["shared"]), 2)
            self.assertTrue(all(name not in archive.namelist() for name in record["shared"]))
        self.pointer.write_text("future captures may choose another basis", encoding="ascii")
        result = self.call("restore")
        self.assertEqual(result.returncode, 0, result.stderr)
        with tarfile.open(fileobj=io.BytesIO(result.stdout), mode="r:") as restored:
            self.assertEqual({m.name: restored.extractfile(m).read() for m in restored if m.isfile()}, self.files)

    def test_changed_basis_and_sidecar_do_not_satisfy_original_pin(self):
        self.capture()
        self.basis.write_bytes(self.basis.read_bytes() + b"unexpected bytes")
        sign(self.basis)
        result = self.call("restore")
        self.assertNotEqual(result.returncode, 0)
        self.assertIn(b"Pinned checksum changed", result.stderr)
        self.assertEqual(result.stdout, b"")

    def test_corrupt_package_is_refused_before_streaming(self):
        self.capture()
        self.package.write_bytes(self.package.read_bytes() + b"invalid")
        result = self.call("restore")
        self.assertNotEqual(result.returncode, 0)
        self.assertIn(b"Checksum differs", result.stderr)
        self.assertEqual(result.stdout, b"")

    def test_capture_rejects_missing_blobs_without_a_partial_archive(self):
        self.files.pop(blob(b"application to recover"))
        result = self.call("create", tar_bytes(self.files))
        self.assertNotEqual(result.returncode, 0)
        self.assertIn(b"Missing image config or layer", result.stderr)
        self.assertEqual(list(self.release.iterdir()), [])

    def test_oci_graph_cannot_disagree_with_docker_manifest(self):
        manifest = json.loads(self.files["manifest.json"])
        manifest[0]["Layers"].reverse()
        self.files["manifest.json"] = json.dumps(manifest).encode()
        result = self.call("create", tar_bytes(self.files))
        self.assertNotEqual(result.returncode, 0)
        self.assertIn(b"Docker and OCI image manifests differ", result.stderr)
        self.assertEqual(list(self.release.iterdir()), [])

    def test_capture_rejects_tag_that_could_repoint_a_live_application(self):
        manifest = json.loads(self.files["manifest.json"])
        manifest[0]["RepoTags"] = ["crediario-boletos:latest"]
        self.files["manifest.json"] = json.dumps(manifest).encode()
        result = self.call("create", tar_bytes(self.files))
        self.assertNotEqual(result.returncode, 0)
        self.assertIn(b"Unexpected rollback tag", result.stderr)
        self.assertEqual(list(self.release.iterdir()), [])


if __name__ == "__main__":
    unittest.main()
