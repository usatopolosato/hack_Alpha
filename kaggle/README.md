# Kaggle inference endpoint (prototype)

The notebook starts a one-worker FastAPI job queue on `127.0.0.1:8000`, downloads the standalone `cloudflared` Linux binary if needed, and launches:

```bash
cloudflared tunnel --url http://127.0.0.1:8000
```

Cloudflare Quick Tunnels are free and do not require a Cloudflare account or domain. They generate a new public `*.trycloudflare.com` URL each session. The notebook prints that URL and a random one-session API token. Paste both into the local app. The token is an application-level guard because anyone who learns the tunnel URL can reach the public endpoint.

## Notebook steps

1. Use a Kaggle notebook with Internet enabled and a GPU accelerator selected. Kaggle availability, quota, session lifetime, and scratch disk vary; rehearse a cold start before a demo.
2. Make `inference_server.py` and `requirements.txt` available in the notebook's working directory (for example, copy them into `/kaggle/working/kaggle/`).
3. Install the Python packages:

   ```python
   %pip install -q -r /kaggle/working/kaggle/requirements.txt
   ```

4. Start the server and tunnel in a notebook cell:

   ```python
   !python /kaggle/working/kaggle/inference_server.py
   ```

5. Keep that cell running. Copy the generated HTTPS URL and the session token from its output into the local app.

The default model is `Qwen/Qwen3.8-Flash-Next`, loaded lazily at the first job through AirLLM's `AutoModel.from_pretrained` and `model.generate` interface. This model requires AirLLM 3.3.0 or newer and the current Transformers `main` branch for its `qwen4_exp` implementation. AirLLM reports about 5.95 GB VRAM on an RTX 4090, but also about 64 GB host RAM and roughly 360 GB disk for the checkpoint/splitting workflow. Kaggle's free notebook storage may be insufficient, so verify RAM/disk and do a cold-start rehearsal before choosing this model for a demo. `compression="4bit"` uses AirLLM's weight-compression option and `bitsandbytes`; it does not remove the need to stage the source checkpoint. To change the model before starting the server:

```python
import os
os.environ["AIRLLM_MODEL_ID"] = "Qwen/Qwen3.8-Flash-Next"
os.environ["AIRLLM_COMPRESSION"] = "4bit"
```

## API

- `POST /analyze` — `{ "fileName": "process.json", "format": "json", "content": "..." }` → `{ "job_id": "..." }`
- `GET /status/{job_id}` → `pending`, `completed` with structured findings, or `failed`
- `GET /health` — local notebook health check

Every route except `/health` requires the `x-session-token` header. The model response is schema-validated before it leaves Kaggle. The worker does not output numeric savings; time changes remain editable hypotheses in the local To-Be simulation.

## Free-tier limits

Quick Tunnels have no uptime guarantee, the hostname changes each run, and the URL is accessible to anyone who has it. Do not send sensitive process data. The local app confirms the transfer before sending. Kaggle GPU allocation and session limits are not guaranteed. This prototype uses short HTTP submit/status calls rather than a long-held request or SSE stream.

References: [Cloudflare Quick Tunnels](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/), [Cloudflare connection timeouts](https://developers.cloudflare.com/speed/optimization/protocol/http2-to-origin/), [AirLLM README](https://github.com/lyogavin/airllm), [Kaggle Notebooks](https://www.kaggle.com/docs/notebooks).
