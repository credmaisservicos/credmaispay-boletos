"""Limites e validação de arquivo (MIME real, tamanho, páginas, pixels). O conteúdo do cliente é dado não confiável."""
import io, os, time

MAX_BYTES = int(os.environ.get("VISION_MAX_BYTES", 22_000_000))
MAX_IDENTITY_BYTES = int(os.environ.get("VISION_MAX_IDENTITY_BYTES", 15 * 1024 * 1024))
MAX_PAGES = int(os.environ.get("VISION_MAX_PAGES", 12))
MAX_PIXELS = int(os.environ.get("VISION_MAX_PIXELS", 25_000_000))
MAX_EDGE = int(os.environ.get("VISION_MAX_EDGE", 2200))   # lado maior após reduzir, para o OCR
DEADLINE_SECONDS = float(os.environ.get("VISION_DEADLINE_SECONDS", 90))


class Rejected(Exception):
    def __init__(self, status: int, code: str):
        super().__init__(code)
        self.status, self.code = status, code


def check_deadline(deadline: float) -> None:
    if time.monotonic() > deadline:
        raise Rejected(504, "timeout")


def sniff(data: bytes) -> str | None:
    """Tipo pelos primeiros bytes; o Content-Type enviado não vale."""
    if data[:3] == b"\xff\xd8\xff":
        return "image/jpeg"
    if data[:8] == b"\x89PNG\r\n\x1a\n":
        return "image/png"
    if data[:5] == b"%PDF-":
        return "application/pdf"
    return None


def image_size(data: bytes) -> tuple[int, int]:
    """Dimensões lidas só do cabeçalho (sem decodificar), para recusar bombas de descompressão antes de alocar."""
    from PIL import Image
    try:
        with Image.open(io.BytesIO(data)) as image:
            return image.size
    except Image.DecompressionBombError as error:
        raise Rejected(413, "pixels_demais") from error
    except Exception as error:  # noqa: BLE001 - qualquer falha de formato vira recusa
        raise Rejected(422, "imagem_invalida") from error


def check_image(data: bytes) -> None:
    width, height = image_size(data)
    if width < 1 or height < 1 or width * height > MAX_PIXELS:
        raise Rejected(413, "pixels_demais")
