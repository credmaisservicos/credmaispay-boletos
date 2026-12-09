"""Verify the offline UniFace QA probe without loading libraries or weights."""
import hashlib
import pathlib
import tempfile
import unittest
from types import SimpleNamespace
from unittest import mock

import qa_uniface_contract


class UniFaceContractProbe(unittest.TestCase):
    def setUp(self):
        directory = pathlib.Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.weights = directory / "auraface_r100.onnx"
        contents = b"synthetic weights"
        self.weights.write_bytes(contents)
        self.enterContext(mock.patch.object(
            qa_uniface_contract, "AURAFACE_SHA256", hashlib.sha256(contents).hexdigest(),
        ))
        self.version = self.enterContext(mock.patch.object(
            qa_uniface_contract, "version", return_value="4.4.1",
        ))

        self.start = mock.Mock()
        self.embedding = mock.Mock(return_value=SimpleNamespace(shape=(1, 512)))
        self.numpy = mock.Mock()
        self.numpy.isfinite.return_value.all.return_value = True
        start = self.start
        embed = self.embedding

        class BaseRecognizer:
            def __init__(self, **kwargs):
                start(**kwargs)

            def get_embedding(self, image):
                return embed(image)

        self.enterContext(mock.patch.dict("sys.modules", {
            "numpy": self.numpy,
            "uniface.recognition.base": SimpleNamespace(
                BaseRecognizer=BaseRecognizer, PreprocessConfig=SimpleNamespace,
            ),
        }))

    def test_probe_uses_explicit_verified_local_weights_and_cpu(self):
        qa_uniface_contract.probe(self.weights)
        self.version.assert_called_once_with("uniface")
        self.start.assert_called_once_with(
            model_path=str(self.weights.resolve()),
            preprocessing=SimpleNamespace(input_mean=127.5, input_std=127.5, input_size=(112, 112)),
            providers=["CPUExecutionProvider"],
        )
        self.numpy.zeros.assert_called_once_with((112, 112, 3), dtype=self.numpy.uint8)
        self.embedding.assert_called_once_with(self.numpy.zeros.return_value)
        self.numpy.isfinite.assert_called_once_with(self.embedding.return_value)

    def test_corrupt_or_missing_weights_are_rejected_before_model_start(self):
        self.weights.write_bytes(b"damaged bytes")
        with self.assertRaisesRegex(ValueError, "SHA-256"):
            qa_uniface_contract.probe(self.weights)
        self.weights.unlink()
        with self.assertRaises(FileNotFoundError):
            qa_uniface_contract.probe(self.weights)
        self.version.assert_not_called()
        self.start.assert_not_called()

    def test_unverified_library_version_is_rejected_before_model_start(self):
        self.version.return_value = "4.0.0"
        with self.assertRaisesRegex(ValueError, "4.4.1"):
            qa_uniface_contract.probe(self.weights)
        self.start.assert_not_called()

    def test_wrong_shape_or_nonfinite_embedding_is_rejected(self):
        for shape, finite in [((1, 16), True), ((1, 512), False)]:
            with self.subTest(shape=shape, finite=finite):
                self.embedding.return_value = SimpleNamespace(shape=shape)
                self.numpy.isfinite.return_value.all.return_value = finite
                with self.assertRaisesRegex(ValueError, "embedding"):
                    qa_uniface_contract.probe(self.weights)
