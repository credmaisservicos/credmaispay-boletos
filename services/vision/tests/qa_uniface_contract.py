"""Offline Linux QA for the proposed contract encoder using a synthetic image."""
import argparse
import hashlib
from importlib.metadata import version
from pathlib import Path


UNIFACE_VERSION = "4.3.0"
AURAFACE_SHA256 = "a7933ea5330113b01c9b60351d8f4c33003f145d8470ac5f0e52ee2effe25c60"


def probe(weight: Path) -> None:
    weight = weight.resolve(strict=True)
    with weight.open("rb") as file:
        if hashlib.file_digest(file, "sha256").hexdigest() != AURAFACE_SHA256:
            raise ValueError("SHA-256 diverge do AuraFace fixado para a prova")
    if version("uniface") != UNIFACE_VERSION:
        raise ValueError(f"A prova exige a versão UniFace {UNIFACE_VERSION}")

    import numpy as np
    from uniface.recognition.base import BaseRecognizer, PreprocessConfig

    class LocalAuraFace(BaseRecognizer):
        def __init__(self):
            super().__init__(
                model_path=str(weight),
                preprocessing=PreprocessConfig(input_mean=127.5, input_std=127.5, input_size=(112, 112)),
                providers=["CPUExecutionProvider"],
            )

    embedding = LocalAuraFace().get_embedding(np.zeros((112, 112, 3), dtype=np.uint8))
    if embedding.shape != (1, 512) or not np.isfinite(embedding).all():
        raise ValueError("embedding inesperado na prova sintética")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("weight", type=Path, help="arquivo local glintr100.onnx")
    probe(parser.parse_args().weight)
    print("AuraFace em CPU retornou um embedding finito de 512 dimensões para a entrada sintética.")
