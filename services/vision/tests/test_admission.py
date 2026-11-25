"""Admission control tests use only the standard library; no OCR models are needed."""
import os
import json
import socket
import sys
import threading
import time
import unittest
import urllib.error
import urllib.request
from http.server import ThreadingHTTPServer
from unittest import mock

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
os.environ["VISION_GATE_WAIT"] = "0.2"
import app  # noqa: E402


class Admission(unittest.TestCase):
    def setUp(self):
        self.env = mock.patch.dict(os.environ, {"VISION_TOKEN": "teste-token"})
        self.env.start()
        self.addCleanup(self.env.stop)

    @classmethod
    def setUpClass(cls):
        cls.server = ThreadingHTTPServer(("127.0.0.1", 0), app.Handler)
        cls.server.daemon_threads = True
        threading.Thread(target=cls.server.serve_forever, daemon=True).start()

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()

    def test_busy_worker_rejects_before_reading_request_body(self):
        app.GATE.acquire()
        client = socket.create_connection(self.server.server_address, timeout=2)
        client.settimeout(1)
        try:
            client.sendall(("POST /v1/ocr HTTP/1.1\r\nHost: localhost\r\nAuthorization: Bearer teste-token\r\n"
                            "Content-Length: 100\r\nConnection: close\r\n\r\n").encode())
            self.assertIn(b" 429 ", client.recv(1024))
        finally:
            client.close()
            app.GATE.release()

    def test_slow_inference_cannot_return_a_verdict_after_deadline(self):
        original_route = app.ROUTES["/v1/ocr"]
        original_deadline = app.limits.DEADLINE_SECONDS

        def slow_result(_body, _deadline):
            time.sleep(0.04)
            return {"overall": "verified"}

        app.ROUTES["/v1/ocr"] = slow_result
        app.limits.DEADLINE_SECONDS = 0.01
        request = urllib.request.Request(
            f"http://127.0.0.1:{self.server.server_address[1]}/v1/ocr",
            data=b"x",
            headers={"Authorization": "Bearer teste-token"},
            method="POST",
        )
        try:
            with mock.patch.object(app, "ensure_ready"):
                with self.assertRaises(urllib.error.HTTPError) as error:
                    urllib.request.urlopen(request, timeout=2)
            self.assertEqual(error.exception.code, 504)
            self.assertEqual(json.loads(error.exception.read()), {"error": "timeout"})
            error.exception.close()
        finally:
            app.ROUTES["/v1/ocr"] = original_route
            app.limits.DEADLINE_SECONDS = original_deadline


if __name__ == "__main__":
    unittest.main()
