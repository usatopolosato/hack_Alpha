"""Embed the current runtime so Colab never silently clones obsolete GitHub code."""
import base64
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def build():
    files = ["inference/inference_server.py", "inference/analysis_core.py", "inference/requirements.txt", "Test data/process.schema.json"]
    payload = {name: base64.b64encode((ROOT / name).read_bytes()).decode() for name in files}
    code = f'''# Automatically generated from the local project. No token is stored in this notebook.
import base64, json, os, sys, subprocess, threading, time
from pathlib import Path
from google.colab import files

if globals().get("PROCESS_ARCHITECT_STARTED"):
    raise RuntimeError("Server already started. Restart the Colab session before running again.")
os.environ["MODEL_ID"] = "Qwen/Qwen3-4B-Instruct-2507"
os.environ["TOKENIZERS_PARALLELISM"] = "false"
os.environ["HF_HOME"] = "/content/huggingface"
root = Path("/content/process-architect")
bundle = {payload!r}
for name, data in bundle.items():
    target = root / name
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_bytes(base64.b64decode(data))
import torch
if not torch.cuda.is_available():
    raise RuntimeError("GPU not allocated. Select T4; no paid plan is required by this script.")
print("GPU:", torch.cuda.get_device_name(0))
subprocess.run([sys.executable, "-m", "pip", "install", "-q", "-r", str(root / "inference/requirements.txt")], check=True)
sys.path.insert(0, str(root / "inference"))
import inference_server as server
server.on_session_ready = lambda path: files.download(str(path))
PROCESS_ARCHITECT_STARTED = True
print("Loading", server.MODEL_ID, "before opening the tunnel. First run downloads approximately 8 GB.")
server.main()
'''
    notebook = {"nbformat": 4, "nbformat_minor": 5, "metadata": {"accelerator": "GPU", "kernelspec": {"name": "python3", "display_name": "Python 3"}}, "cells": [
        {"cell_type": "markdown", "metadata": {}, "source": ["# AI Process Architect — запуск одной ячейкой\n", "Выберите T4 и выполните единственную ячейку кода. Установка, загрузка небольшой модели, сервер и туннель запускаются по порядку. Разрешите скачивание process-architect-session.json: START.cmd подхватит его автоматически. Не публикуйте файл сессии. Последняя ячейка остаётся работающей. Ресурсы GPU не гарантированы Google.\n"]},
        {"cell_type": "code", "execution_count": None, "metadata": {}, "outputs": [], "source": code.splitlines(keepends=True)},
    ]}
    target = ROOT / "colab/AI_Process_Architect_Colab.ipynb"
    target.write_text(json.dumps(notebook, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    return target


if __name__ == "__main__":
    print(build())
