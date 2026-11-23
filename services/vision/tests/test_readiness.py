"""Readiness must fail closed when OCR or face models cannot initialize."""
import json
import os
import sys
import threading
import unittest
import urllib.error
import urllib.request
from http.server import ThreadingHTTPServer
from unittest import mock

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
import app  # noqa: E402


class Readiness(unittest.TestCase):
    def setUp(self):
        self.env = mock.patch.dict(os.environ, {"VISION_TOKEN": "readiness-test-token"})
        self.env.start()
        self.addCleanup(self.env.stop)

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

    def get_ready(self, token="readiness-test-token"):
        headers = {"Authorization": f"Bearer {token}"} if token else {}
        request = urllib.request.Request(self.url + "/readyz", headers=headers)
        try:
            with urllib.request.urlopen(request, timeout=3) as response:
                return response.status, json.loads(response.read())
        except urllib.error.HTTPError as error:
            body = json.loads(error.read())
            error.close()
            return error.code, body

    def test_readiness_is_authenticated_and_reports_initialized_engines(self):
        self.assertEqual(self.get_ready(token=None), (401, {"ready": False}))
        app._READY = False
        with mock.patch.object(app, "initialize_engines") as initialize:
            self.assertEqual(self.get_ready(), (200, {"ready": True}))
        initialize.assert_called_once_with()

    def test_readiness_does_not_expose_model_initialization_errors(self):
        app._READY = False
        with mock.patch.object(app, "initialize_engines", side_effect=RuntimeError("private model path")), \
             mock.patch.object(app.log, "error"):
            status, body = self.get_ready()
        self.assertEqual(status, 503)
        self.assertEqual(body, {"ready": False})


if __name__ == "__main__":
    unittest.main()
