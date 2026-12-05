import json
from pathlib import Path
import sys
import tempfile
import time
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
from launch import import_session


class LaunchTests(unittest.TestCase):
    def test_imports_only_connection_fields(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "session.json"
            path.write_text(json.dumps({"createdAt": time.time(), "modelId": "test", "tunnelUrl": "https://test.trycloudflare.com", "sessionToken": "test-fixture-only"}))
            with patch("launch.request") as request:
                import_session(path)
                request.assert_called_once_with("http://127.0.0.1:3001/api/ai/config", {"tunnelUrl": "https://test.trycloudflare.com", "sessionToken": "test-fixture-only"})

    def test_expired_session_is_not_applied(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "session.json"
            path.write_text(json.dumps({"createdAt": time.time() - 8000}))
            with patch("launch.request") as request, self.assertRaises(ValueError):
                import_session(path)
            request.assert_not_called()

    def test_future_session_is_not_applied(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "session.json"
            path.write_text(json.dumps({"createdAt": time.time() + 8000}))
            with self.assertRaises(ValueError):
                import_session(path)


if __name__ == "__main__":
    unittest.main()
