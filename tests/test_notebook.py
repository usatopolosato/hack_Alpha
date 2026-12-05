import ast
import base64
import json
from pathlib import Path
import unittest

ROOT = Path(__file__).resolve().parents[1]


class NotebookTests(unittest.TestCase):
    def test_cells_parse_and_payload_is_current(self):
        nb = json.loads((ROOT / "colab/AI_Process_Architect_Colab.ipynb").read_text(encoding="utf-8-sig"))
        code = [cell for cell in nb["cells"] if cell["cell_type"] == "code"]
        self.assertEqual(len(code), 6)
        self.assertEqual(len({cell["id"] for cell in nb["cells"]}), len(nb["cells"]))
        bundle = None
        for cell in code:
            tree = ast.parse("".join(cell["source"]))
            for node in ast.walk(tree):
                if isinstance(node, ast.Assign) and any(isinstance(target, ast.Name) and target.id == "bundle" for target in node.targets):
                    bundle = ast.literal_eval(node.value)
        self.assertIsNotNone(bundle)
        self.assertIn("inference/tunnel_manager.py", bundle)
        for name, encoded in bundle.items():
            self.assertEqual(base64.b64decode(encoded), (ROOT / name).read_bytes(), name)

    def test_no_automatic_stop_or_unconditional_second_tunnel(self):
        nb = json.loads((ROOT / "colab/AI_Process_Architect_Colab.ipynb").read_text(encoding="utf-8-sig"))
        last = ast.parse("".join([c for c in nb["cells"] if c["cell_type"] == "code"][-1]["source"]))
        for node in last.body:
            # Stop/reconnect calls must be inside callbacks, never top-level.
            if isinstance(node, ast.Expr) and isinstance(node.value, ast.Call):
                self.assertNotEqual(getattr(node.value.func, "attr", None), "stop_connection")
                self.assertNotEqual(getattr(node.value.func, "attr", None), "connect_tunnel")


if __name__ == "__main__":
    unittest.main()
