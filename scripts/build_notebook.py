"""Generate a readable, restartable notebook from local runtime sources."""
import base64
import hashlib
import json
from pathlib import Path
from notebook_cells import cells

ROOT = Path(__file__).resolve().parents[1]

def build():
    names = ["inference/inference_server.py", "inference/analysis_core.py", "inference/tunnel_manager.py", "inference/structured_output.py", "inference/session_ui.py", "inference/requirements.txt", "Test data/process.schema.json"]
    bundle = {name: base64.b64encode((ROOT / name).read_bytes()).decode() for name in names}
    fingerprint = hashlib.sha256(json.dumps(bundle, sort_keys=True).encode()).hexdigest()
    notebook = {"nbformat": 4, "nbformat_minor": 5, "metadata": {"accelerator": "GPU", "kernelspec": {"name": "python3", "display_name": "Python 3"}}, "cells": cells(bundle, fingerprint)}
    for index, cell in enumerate(notebook["cells"]):
        cell["id"] = f"process-step-{index:02}"
    target = ROOT / "colab/AI_Process_Architect_Colab.ipynb"
    target.write_text(json.dumps(notebook, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    return target

if __name__ == "__main__":
    print(build())
