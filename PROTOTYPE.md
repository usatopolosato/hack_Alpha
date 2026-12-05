# Colab tunnel integration prototype

**Throwaway prototype.** It answers one question: can a local analyst upload a JSON or BPMN process, explicitly consent to an external AI handoff, submit an asynchronous Google Colab/AirLLM job through a temporary Cloudflare Quick Tunnel, and apply a finding to a separate To-Be scenario?

## Run locally

Install the JavaScript workspace dependencies with Bun, then start both local services:

```powershell
bun install
bun run dev
```

Open the Vite URL printed in the terminal (normally `http://127.0.0.1:5173`). The backend only listens on `127.0.0.1:3001`; the local app proxies `/api` requests to it.

Optional backend environment variables:

```powershell
$env:AI_TUNNEL_URL = "https://your-words.trycloudflare.com"
$env:AI_TUNNEL_TOKEN = "token-printed-by-the-notebook"
bun run dev
```

The URL and token can also be pasted into the UI. Configuration and job state live in memory only.

## Start the Colab side

Follow [inference/README.md](inference/README.md) and open [the Colab notebook](colab/AI_Process_Architect_Colab.ipynb). Colab needs Internet enabled and a GPU runtime. GPU, disk, session time, and cold-start duration vary; the local app still works as a UI and To-Be editor when Colab is unavailable.

The Quick Tunnel needs no Cloudflare account, but its URL is temporary and public. The notebook generates a random session token; the API requires it on every request. Keep the notebook private and do not share the token.

## Prototype boundary

- The pre-quantized Llama 3.1 405B model is loaded lazily through AirLLM. Inference runs in one in-memory worker; jobs are lost when the Colab session ends.
- AI output suggests methods and technologies but never invents numeric savings. The analyst edits time assumptions locally; the formula preview uses the supplied linear JSON calculations.
- BPMN/XML task elements can receive recommendations, but this slice does not parse BPMN timing extensions or calculate branch KPIs.
- No data, job, tunnel configuration, or To-Be scenario is persisted.
- This is a local demonstration, not a production service. Quick Tunnels are intended for testing/development and have no uptime guarantee.
