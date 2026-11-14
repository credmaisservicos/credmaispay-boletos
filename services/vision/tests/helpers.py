"""Fixtures sintéticos: nenhum documento ou rosto de cliente real."""
import io
import random

from PIL import Image, ImageDraw, ImageFont

STATEMENT = ["EXTRATO CONTA CORRENTE", "05/08/2026 PIX ENVIADO JOAO SILVA 1.234,56 D", "06/08/2026 SALARIO EMPRESA XYZ 5.000,00 C", "07/08/2026 BOLETO ENERGIA 210,45 D", "08/08/2026 PIX RECEBIDO MARIA SOUZA 150,00 C", "10/08/2026 COMPRA CARTAO MERCADO CENTRAL 342,10 D", "12/08/2026 TARIFA MENSAL CONTA 29,90 D"]
# Colunas separadas por espaços largos: o reconhecedor pode devolver a caixa em branco (linha perdida). O worker tem de contá-la.
GAPPED = ["EXTRATO CONTA CORRENTE", "05/08/2026  PIX ENVIADO  JOAO SILVA  1.234,56 D", "06/08/2026  SALARIO EMPRESA XYZ  5.000,00 C", "07/08/2026  BOLETO ENERGIA  210,45 D"]


def statement_image(lines=STATEMENT, size=(1400, 700)) -> Image.Image:
    image = Image.new("RGB", size, "white")
    draw = ImageDraw.Draw(image)
    font = ImageFont.load_default(size=34)
    for index, line in enumerate(lines):
        draw.text((40, 40 + index * 80), line, fill="black", font=font)
    return image


def encode(image: Image.Image, fmt: str) -> bytes:
    out = io.BytesIO()
    image.save(out, fmt)
    return out.getvalue()


def scanned_pdf() -> bytes:
    return encode(statement_image(), "PDF")


def multi_page_pdf(pages: int) -> bytes:
    first = statement_image(size=(700, 350))
    out = io.BytesIO()
    first.save(out, "PDF", save_all=True, append_images=[first.copy() for _ in range(pages - 1)])
    return out.getvalue()


def noise_png(size=(600, 400)) -> bytes:
    rng = random.Random(7)
    image = Image.new("RGB", size)
    image.putdata([(rng.randrange(256),) * 3 for _ in range(size[0] * size[1])])
    return encode(image, "PNG")


def huge_png_header(width=60000, height=60000) -> bytes:
    """PNG válido só no cabeçalho: declara 3,6 bilhões de pixels (bomba de descompressão)."""
    import struct, zlib
    def chunk(tag, data):
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data))
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)) + chunk(b"IEND", b"")
