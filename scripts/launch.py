"""Start the local app and import Colab session downloads without copying tokens."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import time
import urllib.request
import webbrowser

ROOT = Path(__file__).resolve().parents[1]


def request(url, data=None):
    raw = None if data is None else json.dumps(data).encode()
    req = urllib.request.Request(url, data=raw, method="GET" if data is None else "PUT", headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=8) as response:
        return json.load(response)


def import_session(path, endpoint="http://127.0.0.1:3001"):
    config = json.loads(path.read_text(encoding="utf-8-sig"))
    if not isinstance(config.get("createdAt"), (int, float)) or not 0 <= time.time() - config["createdAt"] < 7200:
        raise ValueError("Session expired or invalid. Run the new notebook again.")
    # Backend validates URL allowlist and token; never print either field.
    request(endpoint + "/api/ai/config", {"tunnelUrl": config["tunnelUrl"], "sessionToken": config["sessionToken"]})


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--session", type=Path, help="Import one session file into an already running app")
    parser.add_argument("--downloads", type=Path, default=Path.home() / "Downloads")
    args = parser.parse_args()
    if args.session:
        import_session(args.session)
        print("Colab session imported. Open the app and confirm process transmission.")
        return
    bun = shutil.which("bun")
    if not bun:
        candidate = Path.home() / ".bun" / "bin" / "bun.exe"
        if candidate.exists():
            bun = str(candidate)
    if not bun:
        raise SystemExit("Bun not found. Install Bun, reopen the terminal and run START.cmd again.")
    for port in (3001, 5173):
        import socket
        with socket.socket() as sock:
            if sock.connect_ex(("127.0.0.1", port)) == 0:
                raise SystemExit(f"Port {port} is already occupied. Stop the old dev server first; it was not modified.")
    subprocess.run([bun, "install", "--frozen-lockfile"], cwd=ROOT, check=True)
    subprocess.run([shutil.which("python") or os.sys.executable, str(ROOT / "scripts" / "build_notebook.py")], check=True)
    logs = ROOT / ".scratch" / "run"
    logs.mkdir(parents=True, exist_ok=True)
    children, streams = [], []
    flags = subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0
    try:
        for name, command, folder in [
            ("backend", [bun, "--watch", "src/server.ts"], ROOT / "packages/backend"),
            ("frontend", [bun, "node_modules/vite/bin/vite.js", "--host", "127.0.0.1", "--strictPort"], ROOT / "packages/frontend"),
        ]:
            stream = (logs / f"{name}.log").open("w", encoding="utf-8")
            streams.append(stream)
            children.append(subprocess.Popen(command, cwd=folder, stdout=stream, stderr=subprocess.STDOUT, creationflags=flags))
        for _ in range(60):
            if any(child.poll() is not None for child in children):
                raise RuntimeError(f"A server exited. See {logs}")
            try:
                request("http://127.0.0.1:3001/api/ai/config")
                urllib.request.urlopen("http://127.0.0.1:5173", timeout=1).close()
                break
            except Exception:
                time.sleep(1)
        else:
            raise RuntimeError(f"Servers did not become ready. See {logs}")
        webbrowser.open("http://127.0.0.1:5173")
        webbrowser.open("https://colab.research.google.com/")
        notebook = ROOT / "colab/AI_Process_Architect_Colab.ipynb"
        print(f"Upload this notebook to Colab: {notebook}")
        print("Select T4, run the six numbered steps (or Run all) and allow the session JSON download.")
        print(f"Watching {args.downloads} for process-architect-session*.json; Ctrl+C stops local servers.")
        seen = set()
        while True:
            if any(child.poll() is not None for child in children):
                raise RuntimeError(f"A local server stopped. See {logs}")
            candidates = sorted(args.downloads.glob("process-architect-session*.json"), key=lambda p: p.stat().st_mtime, reverse=True)
            if candidates:
                path = candidates[0]
                try:
                    key = hashlib.sha256(path.read_bytes()).hexdigest()
                    if key not in seen:
                        import_session(path)
                        seen.add(key)
                        print("Colab session connected. Refresh the app to show the connection, then upload a process and confirm analysis.")
                except Exception as error:
                    # Exception strings can contain credentials from HTTP URLs: print only the type.
                    print(f"Session not imported ({type(error).__name__}); retrying in 5 seconds.")
            time.sleep(5)
    except KeyboardInterrupt:
        print("Stopping local servers; stop the Colab cell separately.")
    finally:
        for child in children:
            if child.poll() is None:
                if os.name == "nt":
                    subprocess.run(["taskkill", "/PID", str(child.pid), "/T", "/F"], capture_output=True)
                else:
                    child.terminate()
        for stream in streams:
            stream.close()


if __name__ == "__main__":
    main()
