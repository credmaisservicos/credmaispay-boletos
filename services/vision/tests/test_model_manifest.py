"""Verify the model downloader with synthetic bytes and no network."""
import contextlib
import hashlib
import io
import json
import pathlib
import runpy
import shutil
import sys
import tempfile
import unittest
from unittest import mock


class ModelManifest(unittest.TestCase):
    def setUp(self):
        directory = self.enterContext(tempfile.TemporaryDirectory())
        root = pathlib.Path(directory)
        self.script = root / "fetch_models.py"
        shutil.copyfile(pathlib.Path(__file__).resolve().parents[1] / self.script.name, self.script)
        self.dest = root / "weights"
        self.expected = b"synthetic model bytes"
        self.url = "https://models.invalid/example.onnx"
        manifest = {
            "_note": "Test fixture",
            "example.onnx": {"url": self.url, "sha256": hashlib.sha256(self.expected).hexdigest()},
        }
        (root / "models.json").write_text(json.dumps(manifest), encoding="utf-8")
        self.weight = self.dest / "example.onnx"

    def download(self, data):
        with mock.patch.object(sys, "argv", [str(self.script), str(self.dest)]), \
             mock.patch("urllib.request.urlopen", return_value=io.BytesIO(data)) as open_url, \
             contextlib.redirect_stdout(io.StringIO()):
            try:
                runpy.run_path(str(self.script), run_name="__main__")
            finally:
                open_url.assert_called_once_with(self.url, timeout=120)

    def test_matching_weight_is_written(self):
        self.download(self.expected)
        self.assertEqual(self.weight.read_bytes(), self.expected)

    def test_corrupted_weight_cannot_replace_an_existing_verified_weight(self):
        self.dest.mkdir()
        self.weight.write_bytes(self.expected)
        with self.assertRaisesRegex(SystemExit, r"example\.onnx: sha256 .* diverge"):
            self.download(b"damaged synthetic bytes")
        self.assertEqual(self.weight.read_bytes(), self.expected)
