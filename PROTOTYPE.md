# Local-first AI process audit prototype

**Throwaway prototype.** It answers one question: can a deterministic diagnostic signal produce one constrained proposal from a local OpenAI-compatible model, pass schema and policy checks, and be applied to a separate To-Be scenario without changing the As-Is snapshot or sending the process to a cloud AI service? The older Colab/AirLLM tunnel remains available as an optional path.

## Run locally

Install the JavaScript workspace dependencies with Bun:

```powershell
bun install
```

Start a local model (default Ollama, optional llama.cpp) and pull the configured model:

```powershell
bun run llm:start
```

Then start both local services:

```powershell
bun run dev
```

Open the Vite URL printed in the terminal (normally `http://127.0.0.1:5173`). The backend only listens on `127.0.0.1:3001`; the local app proxies `/api` requests to it. The AI connection panel defaults to **Local model** and shows the exact endpoint and model. See [docs/local-llm.md](docs/local-llm.md) for the full harness contract, model sizing, llama.cpp setup, CLI harness, and tests.

A quick smoke test on a small GPU or CPU:

```powershell
bun run llm:start -- -Model qwen2.5:0.5b
$env:LLM_MODEL = "qwen2.5:0.5b"
bun run harness -- "Test data/processes/P001.json"
```

### Optional Colab tunnel

Choose **Colab tunnel** in the AI connection panel, or set the environment before starting:

```powershell
$env:AI_MODE = "tunnel"
$env:AI_TUNNEL_URL = "https://your-words.trycloudflare.com"
$env:AI_TUNNEL_TOKEN = "token-printed-by-the-notebook"
bun run dev
```

The URL and token can also be pasted into the UI. Configuration and job state live in memory only.

## Start the Colab side

Follow [inference/README.md](inference/README.md) and open [the Colab notebook](colab/AI_Process_Architect_Colab.ipynb). Colab needs Internet enabled and a GPU runtime. GPU, disk, session time, and cold-start duration vary; the local app still works as a UI and To-Be editor when Colab is unavailable.

The Quick Tunnel needs no Cloudflare account, but its URL is temporary and public. The notebook generates a random session token; the API requires it on every request. Keep the notebook private and do not share the token.

## Prototype boundary

- Local mode calls an OpenAI-compatible endpoint on the configured machine, one structured request per deterministic signal. The model is not called when no signal exists. A failed proposal gets at most three retries and then a visible no-change fallback.
- The optional pre-quantized Llama 3.1 405B model is loaded lazily through AirLLM. Inference runs in one in-memory worker; jobs are lost when the Colab session ends.
- AI output suggests methods and technologies but never invents numeric savings. The analyst edits time assumptions locally; the formula preview uses the supplied linear JSON calculations.
- Local model analysis requires the supplied JSON process format with timing fields. BPMN/XML task elements can receive recommendations through the optional Colab path, but this slice does not parse BPMN timing extensions or calculate branch KPIs.
- No data, job, tunnel configuration, or To-Be scenario is persisted.
- This is a local demonstration, not a production service. Quick Tunnels are intended for testing/development and have no uptime guarantee.
