"""Worker de ponta a ponta com fixtures sintéticos. Roda no CI (precisa de onnxruntime/opencv/rapidocr/pypdfium2 e dos pesos)."""
import base64
from http.client import HTTPConnection
import json
import os
import sys
import threading
import time
import unittest
import weakref
import urllib.error
import urllib.request
from http.server import ThreadingHTTPServer
from unittest import mock

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
sys.path.insert(0, os.path.dirname(__file__))
os.environ["VISION_TOKEN"] = "teste-token"
os.environ["VISION_GATE_WAIT"] = "0.2"
import app  # noqa: E402
import engines  # noqa: E402
import helpers  # noqa: E402
import limits  # noqa: E402


class Base(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.server = ThreadingHTTPServer(("127.0.0.1", 0), app.Handler)
        cls.server.daemon_threads = True
        threading.Thread(target=cls.server.serve_forever, daemon=True).start()
        cls.url = f"http://127.0.0.1:{cls.server.server_address[1]}"

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()

    def post(self, path, body, token="teste-token"):
        headers = {"Authorization": f"Bearer {token}"} if token else {}
        request = urllib.request.Request(self.url + path, data=body, headers=headers, method="POST")
        try:
            with urllib.request.urlopen(request, timeout=120) as response:
                return response.status, json.loads(response.read())
        except urllib.error.HTTPError as error:
            return error.code, json.loads(error.read())


class Auth(Base):
    def test_sem_token_ou_token_errado_e_401(self):
        self.assertEqual(self.post("/v1/ocr", b"x", token=None)[0], 401)
        self.assertEqual(self.post("/v1/ocr", b"x", token="outro")[0], 401)

    def test_healthz_nao_exige_token_e_nao_vaza_nada(self):
        with urllib.request.urlopen(self.url + "/healthz") as response:
            self.assertEqual(json.loads(response.read()), {"ok": True})


class Ocr(Base):
    def test_pdf_escaneado_e_lido_com_origem_por_pagina(self):
        status, out = self.post("/v1/ocr", helpers.scanned_pdf())
        self.assertEqual(status, 200)
        page = out["pages"][0]
        self.assertEqual((page["page"], page["source"]), (1, "ocr"))
        self.assertRegex(page["text"].upper(), r"PIX|SALARIO|EXTRATO")
        self.assertGreater(page["confidence"], 0.5)

    def test_imagem_escaneada_png(self):
        status, out = self.post("/v1/ocr", helpers.encode(helpers.statement_image(), "PNG"))
        self.assertEqual(status, 200)
        self.assertRegex(out["pages"][0]["text"], r"1\.234,56")
        self.assertEqual(out["pages"][0]["unreadable"], 0)

    def test_linha_nao_lida_nunca_some_em_silencio(self):
        status, out = self.post("/v1/ocr", helpers.encode(helpers.statement_image(helpers.GAPPED), "PNG"))
        self.assertEqual(status, 200)
        page = out["pages"][0]
        # Ou a linha de 1.234,56 foi lida, ou a página declara caixas ilegíveis (o app então usa a leitura por imagem).
        self.assertTrue("1.234,56" in page["text"] or page["unreadable"] > 0, page)

    def test_ilegivel_volta_sem_texto_ou_confianca_baixa(self):
        status, out = self.post("/v1/ocr", helpers.noise_png())
        self.assertEqual(status, 200)
        page = out["pages"][0]
        self.assertTrue(page["chars"] < 20 or page["confidence"] < 0.6)

    def test_pdf_com_paginas_demais_e_truncado_nao_recusado(self):
        status, out = self.post("/v1/ocr", helpers.multi_page_pdf(limits.MAX_PAGES + 3))
        self.assertEqual(status, 200)
        self.assertTrue(out["truncated"])
        self.assertEqual(len(out["pages"]), limits.MAX_PAGES)

    def test_arquivos_maliciosos_ou_de_tipo_errado_sao_recusados_pelo_conteudo(self):
        for blob in (b"<html><script>alert(1)</script></html>", b"MZ\x90\x00" + b"\0" * 64, b"PK\x03\x04" + b"\0" * 64, b"#!/bin/sh\nrm -rf /\n"):
            self.assertEqual(self.post("/v1/ocr", blob)[0], 415, blob[:6])

    def test_bomba_de_pixels_e_recusada_antes_de_decodificar(self):
        self.assertEqual(self.post("/v1/ocr", helpers.huge_png_header()), (413, {"error": "pixels_demais"}))

    def test_pdf_corrompido_e_422(self):
        self.assertEqual(self.post("/v1/ocr", b"%PDF-1.4 isto nao e um pdf")[0], 422)

    def test_corpo_acima_do_limite_e_recusado(self):
        client = HTTPConnection(*self.server.server_address, timeout=5)
        self.addCleanup(client.close)
        client.request("POST", "/v1/ocr", headers={
            "Authorization": "Bearer teste-token",
            "Content-Length": str(limits.MAX_BYTES + 1),
        })
        with client.getresponse() as response:
            self.assertEqual(response.status, 413)

    def test_prazo_vencido_devolve_parcial_marcado(self):
        out = engines.ocr(helpers.scanned_pdf(), time.monotonic() - 1)
        self.assertTrue(out["timed_out"])
        self.assertEqual(out["pages"], [])

    def test_pdf_raster_da_pagina_anterior_e_liberada_antes_da_proxima(self):
        previous = None

        class Raster:
            pass

        def pages(_data, _deadline):
            nonlocal previous
            for number in range(1, 3):
                if previous is not None:
                    self.assertIsNone(previous())
                image = Raster()
                previous = weakref.ref(image)
                yield number, image, 2
                del image

        with mock.patch.object(engines, "_pdf_pages", pages), \
             mock.patch.object(engines, "_engine", return_value=lambda _image: ([], None)), \
             mock.patch.object(engines, "page_text", return_value=("", 0.0, 0)):
            result = engines.ocr(b"%PDF-1.4", time.monotonic() + 10)
        self.assertEqual(len(result["pages"]), 2)


class Concurrency(Base):
    def test_segunda_requisicao_simultanea_recebe_429_e_a_primeira_termina(self):
        started = threading.Event()
        original = app.ROUTES["/v1/ocr"]

        def slow(body, deadline):
            started.set()
            time.sleep(1.0)
            return {"pages": []}

        app.ROUTES["/v1/ocr"] = slow
        try:
            first = []
            thread = threading.Thread(target=lambda: first.append(self.post("/v1/ocr", b"x")))
            thread.start()
            started.wait(5)
            self.assertEqual(self.post("/v1/ocr", b"x"), (429, {"error": "ocupado"}))
            thread.join()
            self.assertEqual(first[0][0], 200)
        finally:
            app.ROUTES["/v1/ocr"] = original


class Identity(Base):
    @staticmethod
    def body(document, frames):
        enc = lambda blob: base64.b64encode(blob).decode()  # noqa: E731
        return json.dumps({"document": enc(document), "frames": [enc(f) for f in frames]}).encode()

    def test_imagens_sem_rosto_dao_inconclusivo_com_estados_separados(self):
        blob = helpers.noise_png()
        status, out = self.post("/v1/identity/compare", self.body(blob, [blob, blob]))
        self.assertEqual(status, 200)
        self.assertEqual(out["overall"], "inconclusive")
        self.assertEqual(out["quality"]["document"]["reasons"], ["sem_rosto"])
        self.assertEqual({k: out[k]["state"] for k in ("match", "quality", "antispoof")},
                         {"match": "inconclusive", "quality": "inconclusive", "antispoof": "inconclusive"})

    def test_quadros_insuficientes_ou_arquivo_invalido(self):
        blob = helpers.noise_png()
        self.assertEqual(self.post("/v1/identity/compare", self.body(blob, [blob]))[0], 400)
        self.assertEqual(self.post("/v1/identity/compare", self.body(b"<html>", [blob, blob]))[0], 415)
        self.assertEqual(self.post("/v1/identity/compare", b"nao json")[0], 400)

    def test_prazo_expirado_na_ultima_inferencia_nao_produz_parecer(self):
        clock = {"now": 0.0}

        class SlowLastFrame:
            calls = 0

            def analyse(self, _image, *, spoof, deadline):
                self.calls += 1
                if self.calls == 3:
                    clock["now"] = 2.0
                return None

        with mock.patch.object(engines, "decode", return_value=None), \
             mock.patch.object(engines.time, "monotonic", side_effect=lambda: clock["now"]):
            with self.assertRaises(limits.Rejected) as error:
                engines.compare(SlowLastFrame(), b"doc", [b"one", b"two"], 1.0)
        self.assertEqual((error.exception.status, error.exception.code), (504, "timeout"))

    @unittest.skipUnless(os.environ.get("VISION_FACE_FIXTURES"), "defina VISION_FACE_FIXTURES com doc.jpg, same-1/2.jpg, other-1/2.jpg (pessoas com consentimento; nunca clientes)")
    def test_fixtures_faciais_fornecidos(self):
        root = os.environ["VISION_FACE_FIXTURES"]

        def read(name):
            with open(os.path.join(root, name), "rb") as handle:
                return handle.read()

        same = self.post("/v1/identity/compare", self.body(read("doc.jpg"), [read("same-1.jpg"), read("same-2.jpg")]))[1]
        other = self.post("/v1/identity/compare", self.body(read("doc.jpg"), [read("other-1.jpg"), read("other-2.jpg")]))[1]
        self.assertEqual(same["match"]["state"], "compatible")
        self.assertNotEqual(other["match"]["state"], "compatible")


if __name__ == "__main__":
    unittest.main()
