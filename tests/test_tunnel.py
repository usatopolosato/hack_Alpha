import io
import json
from pathlib import Path
import sys
import tempfile
import threading
import time
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "inference"))
from tunnel_manager import TunnelManager, retry_delay


class Output:
    def __init__(self, process, lines):
        self.process, self.lines = process, lines
    def __iter__(self):
        yield from self.lines
        if self.process.code is None:
            self.process.done.wait()
    def close(self):
        self.process.done.set()


class Process:
    def __init__(self, lines, code=None):
        self.code = code
        self.done = threading.Event()
        self.stdout = Output(self, lines)
    def poll(self):
        return self.code
    def terminate(self):
        self.code = -15
        self.done.set()
    kill = terminate
    def wait(self, timeout=None):
        return self.code


SUCCESS = ["Visit https://test-example.trycloudflare.com\n", "Registered tunnel connection connIndex=0\n"]
RATE_LIMIT = ["quick tunnel provisioning failed with status 429: [10000] Tunnelstore request failed\n"]


class TunnelTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.path = Path(self.temp.name) / "session.json"
        self.logs, self.calls, self.waits, self.managers = [], [], [], []
    def tearDown(self):
        for manager in self.managers:
            manager.stop()
        self.temp.cleanup()
    def manager(self, processes, **kwargs):
        def popen(*args, **kw):
            self.calls.append(args)
            return processes.pop(0)
        manager = TunnelManager("cloudflared", "http://127.0.0.1:8000", self.path, "test-token-only", "test-model", popen=popen, log=self.logs.append, **kwargs)
        self.managers.append(manager)
        return manager
    def until(self, condition):
        for _ in range(200):
            if condition():
                return
            time.sleep(.01)
        self.fail("Condition did not become true")
    def test_backoff_respects_retry_after(self):
        self.assertEqual(retry_delay(0, ""), 30)
        self.assertEqual(retry_delay(1, ""), 60)
        self.assertEqual(retry_delay(0, "Retry-After: 120"), 120)
    def test_429_exhausts_three_attempts_without_session(self):
        manager = self.manager([Process(RATE_LIMIT, 1) for _ in range(3)], waiter=lambda delay: self.waits.append(delay) or False)
        manager.start()
        self.until(lambda: manager.state == "failed")
        self.assertEqual(len(self.calls), 3)
        self.assertEqual(self.waits, [30, 60])
        self.assertFalse(self.path.exists())
        self.assertIn("429", manager.error)
    def test_429_then_success(self):
        manager = self.manager([Process(RATE_LIMIT, 1), Process(SUCCESS)], waiter=lambda delay: False)
        manager.start()
        self.assertTrue(manager.wait_ready(2))
        session = json.loads(self.path.read_text())
        self.assertEqual(session["sessionToken"], "test-token-only")
        self.assertEqual(len(self.calls), 2)
        self.assertNotIn("test-token-only", " ".join(self.logs))
    def test_repeated_start_reuses_connection(self):
        manager = self.manager([Process(SUCCESS)])
        manager.start()
        self.assertTrue(manager.wait_ready(2))
        manager.start()
        self.assertEqual(len(self.calls), 1)
        self.assertTrue(manager.wait_ready(0))
    def test_url_without_registration_is_not_ready(self):
        manager = self.manager([Process(SUCCESS[:1], 1)], delays=())
        manager.start()
        self.until(lambda: manager.state == "failed")
        self.assertFalse(self.path.exists())
    def test_timeout_cleans_up_process(self):
        process = Process([])
        manager = self.manager([process], delays=(), startup_timeout=.01)
        manager.start()
        self.until(lambda: manager.state == "failed")
        self.assertIsNotNone(process.poll())
    def test_stop_removes_stale_session(self):
        manager = self.manager([Process(SUCCESS)])
        manager.start()
        self.assertTrue(manager.wait_ready(2))
        manager.stop()
        self.assertFalse(self.path.exists())
        self.assertEqual(manager.state, "stopped")
    def test_restart_after_failed_attempt(self):
        manager = self.manager([Process(RATE_LIMIT, 1), Process(SUCCESS)], delays=())
        manager.start()
        self.until(lambda: manager.state == "failed")
        manager.thread.join(1)
        manager.start()
        self.assertTrue(manager.wait_ready(2))


if __name__ == "__main__":
    unittest.main()
