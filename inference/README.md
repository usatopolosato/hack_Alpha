# Hosted notebook inference endpoint (prototype)

> The default path is now a local OpenAI-compatible model through the backend harness. See [docs/local-llm.md](../docs/local-llm.md). This document describes the optional Colab/AirLLM tunnel.

The notebook starts a one-worker FastAPI job queue on `127.0.0.1:8000`, downloads the standalone `cloudflared` Linux binary if needed, and launches:

```bash
cloudflared tunnel --url http://127.0.0.1:8000
```

Cloudflare Quick Tunnels are free and do not require a Cloudflare account or domain. They generate a new public `*.trycloudflare.com` URL each session. The notebook prints that URL and a random one-session API token. Paste both into the local app. The token is an application-level guard because anyone who learns the tunnel URL can reach the public endpoint.

## Start from the Google Colab notebook

Open [`AI_Process_Architect_Colab.ipynb`](../colab/AI_Process_Architect_Colab.ipynb) in Google Colab, turn **Internet** on, select a **GPU runtime**, then run the cells from top to bottom. It clones this public repository, installs `inference/requirements.txt`, checks the runtime, and starts the inference server and Quick Tunnel. The last cell stays active and prints the current HTTPS URL and one-session token. Paste both into the local app's **AI connection** panel.

Stop the final cell to shut down the API and tunnel. Colab GPU, session lifetime, and scratch disk vary; rehearse a cold start before a demo.

The default model is `unsloth/Meta-Llama-3.1-405B-Instruct-bnb-4bit`, loaded lazily on the first job through AirLLM's `AutoModel.from_pretrained` and `model.generate` interface. It is already a bitsandbytes 4-bit checkpoint, so `AIRLLM_COMPRESSION` defaults to `none` to avoid compressing it again. AirLLM streams layers and reports running Llama 3.1 405B with about 8 GB VRAM; the Hugging Face model repository is about 216 GB. Colab disk availability varies, and AirLLM may need additional temporary space while splitting, so check the notebook preflight and rehearse a cold start.

```python
import os
os.environ["AIRLLM_MODEL_ID"] = "unsloth/Meta-Llama-3.1-405B-Instruct-bnb-4bit"
os.environ["AIRLLM_COMPRESSION"] = "none"
```

## API

- `POST /analyze` — `{ "fileName": "process.json", "format": "json", "content": "..." }` → `{ "job_id": "..." }`
- `GET /status/{job_id}` → `pending`, `completed` with structured findings, or `failed`
- `GET /health` — local notebook health check

Every route except `/health` requires the `x-session-token` header. The model response is schema-validated before it leaves the notebook runtime. The worker does not output numeric savings; time changes remain editable hypotheses in the local To-Be simulation.

## Free-tier limits

Quick Tunnels have no uptime guarantee, the hostname changes each run, and the URL is accessible to anyone who has it. Do not send sensitive process data. The local app confirms the transfer before sending. Colab GPU allocation and session limits are not guaranteed. This prototype uses short HTTP submit/status calls rather than a long-held request or SSE stream.

References: [Cloudflare Quick Tunnels](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/), [AirLLM releases](https://github.com/lyogavin/airllm/releases), [Llama 3.1 405B quantized model](https://huggingface.co/unsloth/Meta-Llama-3.1-405B-Instruct-bnb-4bit), [Google Colab](https://colab.research.google.com/).
