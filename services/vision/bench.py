"""Benchmark do worker (latência por caso). Uso: python bench.py URL TOKEN [N]. Fixtures sintéticos; nada de cliente.
CPU/RAM do contêiner vêm de `docker stats` na VPS (ver docs/operacao-visao.md)."""
import base64
import json
import sys
import time
import urllib.request

sys.path.insert(0, "tests")
import helpers  # noqa: E402

url, token = sys.argv[1], sys.argv[2]
runs = int(sys.argv[3]) if len(sys.argv) > 3 else 5
faces = sys.argv[4] if len(sys.argv) > 4 else None  # pasta com doc.jpg, same-1.jpg, same-2.jpg (retratos de domínio público)


def post(path, body):
    request = urllib.request.Request(url + path, data=body, headers={"Authorization": f"Bearer {token}"}, method="POST")
    started = time.monotonic()
    with urllib.request.urlopen(request, timeout=180) as response:
        json.loads(response.read())
    return time.monotonic() - started


def encode(blob):
    return base64.b64encode(blob).decode()


noise = helpers.noise_png()
cases = (
    ("ocr_pdf_1pag", "/v1/ocr", helpers.scanned_pdf()),
    ("ocr_pdf_5pag", "/v1/ocr", helpers.multi_page_pdf(5)),
    ("ocr_png", "/v1/ocr", helpers.encode(helpers.statement_image(), "PNG")),
    ("identidade_sem_rosto", "/v1/identity/compare", json.dumps({"document": encode(noise), "frames": [encode(noise)] * 3}).encode()),
)
if faces:
    read = lambda n: open(f"{faces}/{n}", "rb").read()  # noqa: E731
    cases += (("identidade_com_rosto_3q", "/v1/identity/compare", json.dumps({"document": encode(read("doc.jpg")), "frames": [encode(read("same-1.jpg")), encode(read("same-2.jpg")), encode(read("same-1.jpg"))]}).encode()),)
for name, path, body in cases:
    post(path, body)  # aquece modelos
    values = sorted(post(path, body) for _ in range(runs))
    print(json.dumps({"caso": name, "n": runs, "min_s": round(values[0], 2), "p50_s": round(values[runs // 2], 2), "max_s": round(values[-1], 2)}), flush=True)
