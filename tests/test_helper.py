"""Offline tests for tools/agent-modules-helper.py. No outbound network."""
from __future__ import annotations

import importlib.util
import json
import os
import tempfile
import threading
import unittest
from http.client import HTTPConnection
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
HELPER_PATH = ROOT / "tools" / "agent-modules-helper.py"


def load_helper(home: str):
    os.environ["HOME"] = home
    spec = importlib.util.spec_from_file_location("agent_modules_helper", HELPER_PATH)
    assert spec and spec.loader
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


class HelperUnitTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls._tmp = tempfile.TemporaryDirectory()
        cls.helper = load_helper(cls._tmp.name)

    @classmethod
    def tearDownClass(cls) -> None:
        cls._tmp.cleanup()

    def test_origin_allowed(self) -> None:
        h = self.helper
        self.assertEqual(h.origin_allowed("http://localhost:5173"), "http://localhost:5173")
        self.assertEqual(h.origin_allowed("http://127.0.0.1:4173"), "http://127.0.0.1:4173")
        self.assertIsNone(h.origin_allowed("https://dash.pages.dev"))
        self.assertIsNone(h.origin_allowed("https://evil.pages.dev"))
        self.assertIsNone(h.origin_allowed("https://evil.example"))
        self.assertIsNone(h.origin_allowed("http://localhost.evil.com"))
        self.assertIsNone(h.origin_allowed(None))
        os.environ["GAW_DASHBOARD_ORIGINS"] = "https://gaw-dashboard.pages.dev"
        try:
            self.assertEqual(
                h.origin_allowed("https://gaw-dashboard.pages.dev"),
                "https://gaw-dashboard.pages.dev",
            )
            self.assertIsNone(h.origin_allowed("https://other.pages.dev"))
        finally:
            os.environ.pop("GAW_DASHBOARD_ORIGINS", None)

    def test_is_newer(self) -> None:
        h = self.helper
        self.assertTrue(h.is_newer("1.0.0", "1.0.1"))
        self.assertFalse(h.is_newer("1.2.0", "1.2.0"))
        self.assertFalse(h.is_newer(None, "1.0.0"))
        self.assertTrue(h.is_newer("v1.0.0", "1.0.1"))
        self.assertFalse(h.is_newer("v1.0.0", "1.0.0"))
        # Only a single leading "v" is stripped; "vv1.0.0" is not treated as 1.0.0.
        self.assertTrue(h.is_newer("vv1.0.0", "1.0.0"))

    def test_unknown_module_update(self) -> None:
        result = self.helper.do_update("not-a-real-module")
        self.assertFalse(result["ok"])
        self.assertEqual(result["error"], "unknown_module")

    def test_latest_version_uses_mocked_registry(self) -> None:
        payload = json.dumps({"version": "4.5.6"}).encode("utf-8")

        class FakeResp:
            def read(self) -> bytes:
                return payload

            def __enter__(self):
                return self

            def __exit__(self, *args):
                return False

        with patch.object(self.helper.urllib.request, "urlopen", return_value=FakeResp()):
            version = self.helper.latest_version({"registry": "npm", "package": "wrangler"})
        self.assertEqual(version, "4.5.6")

    def test_latest_version_returns_none_on_network_failure(self) -> None:
        with patch.object(self.helper.urllib.request, "urlopen", side_effect=OSError("offline")):
            self.assertIsNone(self.helper.latest_version({"registry": "npm", "package": "wrangler"}))


class HelperHttpTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls._tmp = tempfile.TemporaryDirectory()
        cls.helper = load_helper(cls._tmp.name)
        cls.httpd = cls.helper.ThreadingHTTPServer(("127.0.0.1", 0), cls.helper.Handler)
        cls.port = cls.httpd.server_address[1]
        cls.thread = threading.Thread(target=cls.httpd.serve_forever, daemon=True)
        cls.thread.start()

    @classmethod
    def tearDownClass(cls) -> None:
        cls.httpd.shutdown()
        cls.httpd.server_close()
        cls._tmp.cleanup()

    def _conn(self) -> HTTPConnection:
        return HTTPConnection("127.0.0.1", self.port, timeout=5)

    def test_health_and_query_string(self) -> None:
        conn = self._conn()
        conn.request("GET", "/health?x=1")
        res = conn.getresponse()
        body = json.loads(res.read().decode("utf-8"))
        self.assertEqual(res.status, 200)
        self.assertTrue(body["ok"])
        self.assertEqual(body["token"], self.helper.TOKEN)
        conn.close()

    def test_modules_requires_token(self) -> None:
        conn = self._conn()
        conn.request("GET", "/modules")
        res = conn.getresponse()
        self.assertEqual(res.status, 401)
        conn.close()

    def test_options_has_empty_body(self) -> None:
        conn = self._conn()
        conn.request("OPTIONS", "/update", headers={"Origin": "http://localhost:5173"})
        res = conn.getresponse()
        body = res.read()
        self.assertEqual(res.status, 204)
        self.assertEqual(body, b"")
        conn.close()

    def test_update_rejects_non_object_and_missing_id(self) -> None:
        token = self.helper.TOKEN
        conn = self._conn()
        conn.request(
            "POST",
            "/update",
            body=b"[]",
            headers={"x-am-token": token, "Content-Type": "application/json", "Content-Length": "2"},
        )
        res = conn.getresponse()
        self.assertEqual(res.status, 400)
        res.read()
        conn.close()

        conn = self._conn()
        payload = b"{}"
        conn.request(
            "POST",
            "/update",
            body=payload,
            headers={
                "x-am-token": token,
                "Content-Type": "application/json",
                "Content-Length": str(len(payload)),
            },
        )
        res = conn.getresponse()
        self.assertEqual(res.status, 400)
        res.read()
        conn.close()

    def test_update_rejects_oversized_body(self) -> None:
        token = self.helper.TOKEN
        conn = self._conn()
        conn.request(
            "POST",
            "/update",
            body=b"{}",
            headers={
                "x-am-token": token,
                "Content-Type": "application/json",
                "Content-Length": str(self.helper.MAX_BODY_BYTES + 1),
            },
        )
        res = conn.getresponse()
        self.assertEqual(res.status, 400)
        res.read()
        conn.close()


if __name__ == "__main__":
    unittest.main()
