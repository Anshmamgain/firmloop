"""Tests for the compiler handler. No Docker or arduino-cli needed: a fake CLI stands in."""
import base64
import json
import os
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "compiler"))
os.environ["ARDUINO_CLI"] = str(ROOT / "tests" / "fake_arduino_cli.py")
os.environ["PREBUILT_DIR"] = tempfile.mkdtemp()  # empty: nothing to copy
import app  # noqa: E402

GOOD = (ROOT / "compiler" / "warm" / "warm.ino").read_text()


def call(path="/compile", body=None, method="POST", headers=None):
    event = {"rawPath": path, "headers": headers or {}, "body": json.dumps(body or {}),
             "requestContext": {"http": {"method": method}}}
    r = app.handler(event, None)
    return r["statusCode"], json.loads(r.get("body") or "{}")


class SketchGuard(unittest.TestCase):
    def test_accepts_normal_sketches(self):
        self.assertIsNone(app.check_sketch(GOOD))
        self.assertIsNone(app.check_sketch('#include <freertos/FreeRTOS.h>\n#include "esp_camera.h"\nvoid setup(){}\nvoid loop(){}'))

    def test_rejects_file_reads(self):
        bad = [
            '#include "/proc/self/environ"',
            '#include </etc/passwd>',
            '#include "../../secrets.h"',
            'asm(".incbin \\"x\\"");',
            '#embed "x"',
            '#if __has_include("x")\n#endif',
            'const char *p = "/pr\\\noc/1/environ";',  # line continuation trick
            '#pragma GCC dependency "x"',
        ]
        for src in bad:
            with self.subTest(src=src):
                self.assertIsNotNone(app.check_sketch(src))

    def test_rejects_empty_and_huge(self):
        self.assertIsNotNone(app.check_sketch(""))
        self.assertIsNotNone(app.check_sketch("x" * (app.MAX_SKETCH_BYTES + 1)))


class SecretScan(unittest.TestCase):
    def test_finds_partial_leak(self):
        os.environ["COMPILER_TOKEN"] = "a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6"
        try:
            self.assertTrue(app.leaks_secret(b"...e5f6a7b8c9d0e1f2a3b4c5d6..."))
            self.assertFalse(app.leaks_secret(b"nothing to see"))
        finally:
            del os.environ["COMPILER_TOKEN"]


class Handler(unittest.TestCase):
    def test_compiles_and_trims_padding(self):
        code, out = call(body={"sketch": GOOD})
        self.assertEqual(code, 200, out)
        self.assertTrue(out["ok"])
        data = base64.b64decode(out["bin_b64"])
        self.assertEqual(data[0], 0xE9)
        self.assertEqual(len(data) % 4096, 0)
        self.assertLess(len(data), 100_000)  # 0xFF tail trimmed
        self.assertEqual(out["flash_used"], "304,533 bytes (9% of flash)")

    def test_returns_compiler_errors(self):
        code, out = call(body={"sketch": GOOD.replace("delay(", "dealy(")})
        self.assertEqual(code, 200)
        self.assertFalse(out["ok"])
        self.assertIn("'dealy' was not declared", out["errors"])

    def test_withholds_output_that_contains_a_secret(self):
        token = "f00dfeedcafebeef0123456789abcdef"
        os.environ["COMPILER_TOKEN"] = token
        os.environ["ARDUINO_FAKE_LEAK"] = token
        try:
            code, out = call(body={"sketch": GOOD + "\n// LEAK"}, headers={"x-compiler-token": token})
            self.assertEqual(code, 400)
            self.assertIn("withheld", out["error"])
        finally:
            del os.environ["COMPILER_TOKEN"], os.environ["ARDUINO_FAKE_LEAK"]

    def test_token(self):
        os.environ["COMPILER_TOKEN"] = "secret-token-1234"
        try:
            self.assertEqual(call(body={"sketch": GOOD})[0], 401)
            self.assertEqual(call(body={"sketch": GOOD}, headers={"X-Compiler-Token": "secret-token-1234"})[0], 200)
        finally:
            del os.environ["COMPILER_TOKEN"]

    def test_board_allowlist_and_routes(self):
        self.assertEqual(call(body={"sketch": GOOD, "fqbn": "arduino:avr:uno"})[0], 400)
        code, out = call("/health", method="GET")
        self.assertEqual(code, 200)
        self.assertIn(app.DEFAULT_FQBN, out["fqbns"])
        self.assertEqual(call("/nope")[0], 404)

    def test_compiler_gets_no_credentials(self):
        os.environ["AWS_SECRET_ACCESS_KEY"] = "should-not-reach-the-compiler"
        try:
            env = app._compiler_env()
            self.assertNotIn("AWS_SECRET_ACCESS_KEY", env)
            self.assertEqual(env["HOME"], "/tmp")
        finally:
            del os.environ["AWS_SECRET_ACCESS_KEY"]


if __name__ == "__main__":
    unittest.main()
