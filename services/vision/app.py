"""Worker de visão do projeto crediario: OCR e comparação 1:1 de rosto, em CPU, concorrência 1.

Sem estado e sem disco: o arquivo vive só na memória da requisição. Autenticado por token fixo (rede interna do projeto).
"""
import base64
import hmac
import json
import logging
import os
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import limits

log = logging.getLogger("vision")
MAX_FRAMES = 4
GATE = threading.BoundedSemaphore(int(os.environ.get("VISION_CONCURRENCY", 1)))
GATE_WAIT = float(os.environ.get("VISION_GATE_WAIT", 2))
_faces = None
_READY = False
_READY_LOCK = threading.Lock()


def faces():
    global _faces
    if _faces is None:
        import engines
        _faces = engines.Faces()
    return _faces


def initialize_engines():
    """Load both inference engines so readiness reflects usable OCR and identity models."""
    import engines
    engines._engine()
    faces()


def ensure_ready():
    global _READY
    if _READY:
        return
    with _READY_LOCK:
        if not _READY:
            initialize_engines()
            _READY = True


def b64(value, label: str) -> bytes:
    try:
        data = base64.b64decode(value, validate=True)
    except Exception as error:  # noqa: BLE001
        raise limits.Rejected(400, f"{label}_invalido") from error
    if not 1 <= len(data) <= limits.MAX_IDENTITY_BYTES:
        raise limits.Rejected(413, f"{label}_tamanho")
    return data


def run_ocr(body: bytes, deadline: float) -> dict:
    import engines
    if not 1 <= len(body) <= limits.MAX_BYTES:
        raise limits.Rejected(413, "tamanho")
    return engines.ocr(body, deadline)


def run_identity(body: bytes, deadline: float) -> dict:
    import engines
    try:
        payload = json.loads(body)
        document, frames = payload["document"], payload["frames"]
    except Exception as error:  # noqa: BLE001
        raise limits.Rejected(400, "json_invalido") from error
    if not isinstance(frames, list) or not 2 <= len(frames) <= MAX_FRAMES:
        raise limits.Rejected(400, "quadros")
    return engines.compare(faces(), b64(document, "documento"), [b64(f, "quadro") for f in frames], deadline)


ROUTES = {"/v1/ocr": run_ocr, "/v1/identity/compare": run_identity}


class Handler(BaseHTTPRequestHandler):
    server_version = "vision"
    timeout = 30  # leitura do corpo: conexão lenta não segura o worker

    def log_message(self, *_):  # nunca registrar caminho/corpo de requisição
        pass

    def send(self, status: int, payload: dict):
        data = json.dumps(payload).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        if self.path == "/healthz":
            return self.send(200, {"ok": True})
        if self.path != "/readyz":
            return self.send(404, {"error": "nao_encontrado"})
        token = os.environ.get("VISION_TOKEN", "")
        sent = (self.headers.get("Authorization") or "").removeprefix("Bearer ")
        if not token or not hmac.compare_digest(sent.encode(), token.encode()):
            return self.send(401, {"ready": False})
        try:
            ensure_ready()
        except Exception:  # noqa: BLE001 - readiness response/log must not expose model paths or input data
            log.error("model initialization failed")
            return self.send(503, {"ready": False})
        return self.send(200, {"ready": True})

    def do_POST(self):
        handler = ROUTES.get(self.path)
        token = os.environ.get("VISION_TOKEN", "")
        sent = (self.headers.get("Authorization") or "").removeprefix("Bearer ")
        if not token or not hmac.compare_digest(sent.encode(), token.encode()):
            return self.send(401, {"error": "nao_autorizado"})
        if handler is None:
            return self.send(404, {"error": "nao_encontrado"})
        try:
            length = int(self.headers.get("Content-Length", ""))
        except ValueError:
            return self.send(411, {"error": "tamanho_obrigatorio"})
        max_request_bytes = limits.MAX_BYTES if self.path == "/v1/ocr" else limits.MAX_IDENTITY_BYTES * 3
        if length < 1 or length > max_request_bytes:
            return self.send(413, {"error": "tamanho"})
        if not GATE.acquire(timeout=GATE_WAIT):
            return self.send(429, {"error": "ocupado"})
        try:
            try:
                ensure_ready()
            except Exception:  # noqa: BLE001 - inference stays unavailable until model startup succeeds
                log.error("model initialization failed")
                return self.send(503, {"error": "indisponivel"})
            body = self.rfile.read(length)
            started = time.monotonic()
            deadline = started + limits.DEADLINE_SECONDS
            result = handler(body, deadline)
            limits.check_deadline(deadline)
            self.send(200, {**result, "ms": int((time.monotonic() - started) * 1000)})
        except limits.Rejected as rejected:
            self.send(rejected.status, {"error": rejected.code})
        except Exception:  # noqa: BLE001 - nunca devolver detalhes do conteúdo
            log.exception("falha interna")
            self.send(500, {"error": "falha_interna"})
        finally:
            GATE.release()


def main():
    logging.basicConfig(level=logging.INFO)
    if not os.environ.get("VISION_TOKEN"):
        raise SystemExit("VISION_TOKEN é obrigatório")
    server = ThreadingHTTPServer(("0.0.0.0", int(os.environ.get("PORT", 8080))), Handler)
    server.daemon_threads = True
    log.info("vision pronto")
    server.serve_forever()


if __name__ == "__main__":
    main()
