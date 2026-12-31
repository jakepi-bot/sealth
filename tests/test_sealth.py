"""End-to-end tests for the Sealth ingest API + web PWA (stdlib only)."""
from __future__ import annotations

import json
import os
import socket
import subprocess
import sys
import tempfile
import time
import unittest
import urllib.error
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TOKEN = "test-token-123"


def free_port() -> int:
    s = socket.socket()
    s.bind(("127.0.0.1", 0))
    port = s.getsockname()[1]
    s.close()
    return port


def wait_http(url: str, timeout: float = 15.0, headers=None) -> int:
    deadline = time.time() + timeout
    last = None
    while time.time() < deadline:
        try:
            req = urllib.request.Request(url, headers=headers or {})
            with urllib.request.urlopen(req, timeout=2) as r:
                return r.status
        except urllib.error.HTTPError as e:
            return e.code
        except Exception as e:  # noqa: BLE001 - server may still be starting
            last = e
            time.sleep(0.2)
    raise AssertionError(f"server did not come up at {url}: {last!r}")


def post_samples(url: str, samples: str, source: str = "sealth"):
    payload = json.dumps({"source": source, "samples": samples}).encode()
    req = urllib.request.Request(
        url + "/health/v1", data=payload,
        headers={"Authorization": f"Bearer {TOKEN}",
                 "Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=5) as r:
        return r.status, json.loads(r.read().decode())


class SealthE2ETest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory(prefix="sealth-test-")
        cls.ingest_port = free_port()
        cls.web_port = free_port()
        env = dict(os.environ)
        env.update({
            "SEALTH_DATA_DIR": cls.tmp.name,
            "SEALTH_TOKEN": TOKEN,
            "SEALTH_TZ": "UTC",
            "SEALTH_INGEST_PORT": str(cls.ingest_port),
            "SEALTH_WEB_PORT": str(cls.web_port),
        })
        cls.proc = subprocess.Popen(
            [sys.executable, os.path.join(ROOT, "entrypoint.py"), "serve"],
            env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
        cls.ingest = f"http://127.0.0.1:{cls.ingest_port}"
        cls.web = f"http://127.0.0.1:{cls.web_port}"
        wait_http(cls.ingest + "/health", headers={"Authorization": f"Bearer {TOKEN}"})
        wait_http(cls.web + "/api/health")

    @classmethod
    def tearDownClass(cls):
        cls.proc.terminate()
        try:
            cls.proc.wait(timeout=10)
        except subprocess.TimeoutExpired:
            cls.proc.kill()
        cls.tmp.cleanup()

    def test_01_auth_required(self):
        req = urllib.request.Request(self.ingest + "/health/v1")
        with self.assertRaises(urllib.error.HTTPError) as cm:
            urllib.request.urlopen(req, timeout=5)
        self.assertEqual(cm.exception.code, 401)

    def test_02_post_and_dedupe(self):
        samples = "\n".join([
            "steps|2026-12-25T00:00:00-06:00|2026-12-25T00:05:00-06:00|123",
            "sleep|2026-12-24T23:04:00-06:00|2026-12-24T23:44:00-06:00|Core",
            "heart_rate|2026-12-25T08:00:00-06:00|2026-12-25T08:01:00-06:00|62",
        ])
        status, out = post_samples(self.ingest, samples)
        self.assertEqual(status, 200)
        self.assertTrue(out["ok"])
        self.assertEqual(out["parsed"], 3)
        self.assertEqual(out["inserted"], 3)

        status, dup = post_samples(self.ingest, samples)
        self.assertEqual(status, 200)
        self.assertEqual(dup["parsed"], 3)
        self.assertEqual(dup["inserted"], 0)
        self.assertEqual(dup["duplicates"], 3)

    def test_03_alias_and_x_header(self):
        payload = json.dumps({"source": "iphone",
                              "samples": "step_count|2026-12-25T01:00:00-06:00|"
                                         "2026-12-25T01:05:00-06:00|50"}).encode()
        req = urllib.request.Request(
            self.ingest + "/health/v1", data=payload,
            headers={"X-Health-Token": TOKEN, "Content-Type": "application/json"})
        with urllib.request.urlopen(req, timeout=5) as r:
            out = json.loads(r.read().decode())
        self.assertEqual(out["inserted"], 1)

    def test_04_health_reports_count(self):
        req = urllib.request.Request(
            self.ingest + "/health/v1",
            headers={"Authorization": f"Bearer {TOKEN}"})
        with urllib.request.urlopen(req, timeout=5) as r:
            out = json.loads(r.read().decode())
        self.assertGreaterEqual(out["samples"], 4)

    def test_05_web_serves_pwa_and_data(self):
        with urllib.request.urlopen(self.web + "/", timeout=5) as r:
            html = r.read().decode()
        self.assertIn("Sealth", html)

        with urllib.request.urlopen(self.web + "/api/health", timeout=5) as r:
            data = json.loads(r.read().decode())
        self.assertIn("daily", data)
        self.assertIn("catalog", data)
        self.assertIn("settings", data)
        self.assertIn("sync", data)
        # The steps samples posted above should surface in the daily payload.
        self.assertIn("steps", json.dumps(data))
        self.assertIn("2026-12-25", data["daily"]["steps"])

    def test_06_bad_payload_rejected(self):
        payload = json.dumps({"nothing": "here"}).encode()
        req = urllib.request.Request(
            self.ingest + "/health/v1", data=payload,
            headers={"Authorization": f"Bearer {TOKEN}",
                     "Content-Type": "application/json"})
        with self.assertRaises(urllib.error.HTTPError) as cm:
            urllib.request.urlopen(req, timeout=5)
        self.assertEqual(cm.exception.code, 400)


class TokenCommandTest(unittest.TestCase):
    def test_token_command_creates_and_persists(self):
        with tempfile.TemporaryDirectory(prefix="sealth-tok-") as tmp:
            e = dict(os.environ, SEALTH_DATA_DIR=tmp)
            e.pop("SEALTH_TOKEN", None)
            p1 = subprocess.run(
                [sys.executable, os.path.join(ROOT, "entrypoint.py"), "token"],
                env=e, capture_output=True, text=True)
            self.assertEqual(p1.returncode, 0, p1.stderr)
            tok = p1.stdout.strip()
            self.assertGreaterEqual(len(tok), 20)
            self.assertTrue(os.path.isfile(os.path.join(tmp, "token")))
            self.assertEqual(
                oct(os.stat(os.path.join(tmp, "token")).st_mode & 0o777), "0o600")
            p2 = subprocess.run(
                [sys.executable, os.path.join(ROOT, "entrypoint.py"), "token"],
                env=e, capture_output=True, text=True)
            self.assertEqual(p2.stdout.strip(), tok)


if __name__ == "__main__":
    unittest.main()
