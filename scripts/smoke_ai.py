"""Explicit real-model smoke test via the local backend. Never substitutes fake results."""
import argparse
import json
from pathlib import Path
import time
import urllib.request

ROOT = Path(__file__).resolve().parents[1]


def call(path, body=None):
    req = urllib.request.Request("http://127.0.0.1:3001" + path, data=None if body is None else json.dumps(body).encode(), headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=30) as response:
        return json.load(response)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--send", action="store_true", help="Send synthetic public examples to configured Colab")
    args = parser.parse_args()
    if not args.send:
        print("Use --send to explicitly send public synthetic P001/P002/P003 to the configured AI server.")
        return
    health = call("/api/ai/health")
    if health.get("model_status") != "ready":
        raise SystemExit("Model is not ready; check the Colab output.")
    report = {"model": health["model_id"], "tests": []}
    for pid in ("P001", "P002", "P003"):
        path = ROOT / "Test data/processes" / f"{pid}.json"
        start = time.monotonic()
        job = call("/api/ai/analyze", {"fileName": path.name, "format": "json", "content": path.read_text(encoding="utf-8-sig")})
        while time.monotonic() - start < 600:
            result = call("/api/ai/status/" + job["job_id"])
            if result["status"] != "pending":
                break
            time.sleep(2)
        else:
            raise SystemExit(f"{pid}: timeout; job may still be running in Colab.")
        report["tests"].append({"process": pid, "seconds": round(time.monotonic() - start, 2), **result})
        print(pid, result["status"], report["tests"][-1]["seconds"], "seconds")
    target = ROOT / ".scratch/ai-smoke-results.json"
    target.parent.mkdir(exist_ok=True)
    target.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    print("Inspect recommendations and evidence manually:", target)
    if any(item["status"] != "completed" for item in report["tests"]):
        raise SystemExit(1)


if __name__ == "__main__":
    main()
