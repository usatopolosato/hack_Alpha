"""Endpoint unit checks with a test inference adapter; no network or model evaluation."""
import importlib.util
import json
from pathlib import Path
import sys
import tempfile
import threading
import time
import unittest
import urllib.request
import urllib.error
import socket

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "inference"))


@unittest.skipUnless(importlib.util.find_spec("fastapi"), "Install inference requirements for HTTP tests")
class RuntimeTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        import inference_server as server
        cls.module = server
        cls.original_infer = server.infer
        # Explicit test adapter. No model is downloaded and no production fallback is changed.
        server.infer = lambda payload: server.AnalysisResult(summary="TEST ADAPTER вЂ” not a model response", issues=[], recommendations=[])

    @classmethod
    def tearDownClass(cls):
        cls.module.infer = cls.original_infer

    def call(self, path, body=None, token=True):
        # Unit-level endpoint check, deliberately no network/event-loop dependency.
        from fastapi import HTTPException
        key = self.module.SESSION_TOKEN if token else None
        if path == "/health":
            coroutine = self.module.health()
        elif path == "/analyze":
            coroutine = self.module.analyze(self.module.AnalyzeRequest(**body), key)
        else:
            coroutine = self.module.status(path.split("/")[-1], key)
        try:
            coroutine.send(None)
        except StopIteration as result:
            return result.value
        except HTTPException as error:
            raise urllib.error.HTTPError(path, error.status_code, "Endpoint response", {}, None)
        finally:
            coroutine.close()
        raise AssertionError("Endpoint now awaits: update test harness to use an ASGI client")

    def payload(self):
        return {"fileName": "P001.json", "format": "json", "content": (ROOT / "Test data/processes/P001.json").read_text(encoding="utf-8-sig")}

    def test_health_is_not_false_model_ready(self):
        self.assertEqual(self.call("/health")["model_status"], "not_loaded")
        self.assertEqual(self.call("/health")["model_id"], "Qwen/Qwen3-4B-Instruct-2507")

    def test_api_start_is_idempotent(self):
        from types import SimpleNamespace
        from unittest.mock import patch
        done = threading.Event()
        instances = []
        class FakeServer:
            def __init__(self, config):
                instances.append(self)
            def run(self):
                done.wait()
        previous = self.module._api_thread, self.module._api_server
        try:
            with patch.dict(sys.modules, {"uvicorn": SimpleNamespace(Server=FakeServer, Config=lambda *a, **k: None)}), patch.object(self.module, "wait_for_server"):
                self.module.start_api()
                first = self.module._api_thread
                self.module.start_api()
                self.assertIs(first, self.module._api_thread)
                self.assertEqual(len(instances), 1)
        finally:
            done.set()
            if self.module._api_thread:
                self.module._api_thread.join(timeout=1)
            self.module._api_thread, self.module._api_server = previous

    def test_requires_token(self):
        with self.assertRaises(urllib.error.HTTPError) as error:
            self.call("/analyze", self.payload(), token=False)
        self.assertEqual(error.exception.code, 401)

    def test_submit_poll_complete(self):
        accepted = self.call("/analyze", self.payload())
        for _ in range(50):
            result = self.call("/status/" + accepted["job_id"])
            if result["status"] != "pending":
                break
            time.sleep(.01)
        self.assertEqual(result["status"], "completed")
        self.assertIn("TEST ADAPTER", result["result"]["summary"])
        self.assertNotIn("error", result)

    def test_negative_time_rejected_before_inference(self):
        payload = self.payload()
        process = json.loads(payload["content"])
        process["steps"][0]["processing_min"] = -1
        payload["content"] = json.dumps(process)
        with self.assertRaises(urllib.error.HTTPError) as error:
            self.call("/analyze", payload)
        self.assertEqual(error.exception.code, 422)

    def test_bpmn_is_explicitly_unsupported(self):
        with self.assertRaises(urllib.error.HTTPError) as error:
            self.call("/analyze", {"fileName": "p.bpmn", "format": "bpmn", "content": "<xml/>"})
        self.assertEqual(error.exception.code, 422)


if __name__ == "__main__":
    unittest.main()
