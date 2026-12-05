import base64
import html
import json
from pathlib import Path
import re
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "inference"))
from session_ui import connection_html


class SessionUiTests(unittest.TestCase):
    def test_link_round_trip_and_html_escaping(self):
        session = {"tunnelUrl": "https://test.trycloudflare.com", "sessionToken": "test-<script>-fixture", "createdAt": 1000}
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "session.json"
            path.write_text(json.dumps(session))
            markup = connection_html(path)
        encoded = re.search(r"#connect=([A-Za-z0-9_-]+)", markup)[1]
        decoded = json.loads(base64.urlsafe_b64decode(encoded + "=" * (-len(encoded) % 4)))
        self.assertEqual(decoded, session)
        self.assertNotIn("<script>", markup)
        self.assertIn("test-&lt;script&gt;-fixture", markup)
        self.assertIn("127.0.0.1:5173", markup)


if __name__ == "__main__":
    unittest.main()
