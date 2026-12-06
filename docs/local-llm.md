# Local LLM inference and evidence harness

This is the local alternative to the Colab/AirLLM tunnel. The app sends a process
only to an OpenAI-compatible endpoint on the same machine, asks for one proposal per
deterministic diagnostic signal, validates every answer, and applies a safe
no-change fallback when the model cannot comply.

The deterministic audit and the To-Be calculator keep working when the model is
unavailable. The model is optional; it is never the source of the signal, the
evidence, the thresholds, or the arithmetic.

## What the harness guarantees

- The process is decoded with the supplied schema before any model call.
- `diagnose()` produces signals only from the documented thresholds:
  - waiting: `waiting_min >= 10` and at least `15%` of the step cycle;
  - active work: `processing_min >= 5` and at least `20%` of total active time;
  - error rate: `error_rate >= 5%`, diagnostic only and never added to time or cost.
- If there are no signals (`isOptimal`, for example P003), the model is not called,
  `issues` and `recommendations` are empty, and `step_overrides` remain untouched.
- Otherwise the harness creates one structured request per signal. It never asks the
  model to invent issues, evidence, step IDs, or measured savings.
- Every answer is decoded as a strict proposal schema. Extra fields, missing required
  fields, and malformed JSON are rejected.
- `manual_only` accepts only `manual` or `none`, forbids automation of execution, and
  forbids a processing-time claim.
- `human_review` requires a concrete `humanControl` for any automated technology.
- `ocr_llm_human_review` always requires a concrete `humanControl`.
- A rejected answer is retried with the validation error and the previous answer as
  feedback, at most three times after the first attempt.
- After the last rejection the harness returns a `technology: "none"` fallback with
  `needsManualReview: true`, no time assumptions, and a warning. It does not hide the
  failure or fabricate an improvement.
- An unreachable endpoint or timeout fails the job with an actionable message instead
  of silently producing fake proposals.

## Quick start on Windows

From the repository root:

```powershell
# 1. Start Ollama and pull the configured model (no administrator rights).
bun run llm:start

# Optional: install the portable Ollama archive into the user profile first.
bun run llm:start -- -Install

# 2. In the same terminal, load the configured endpoint.
$env:LLM_BASE_URL = "http://127.0.0.1:11434/v1"
$env:LLM_MODEL = "qwen2.5-coder:14b"

# 3. Start the app.
bun run dev
```

Open the Vite URL (normally `http://127.0.0.1:5173`). The **AI connection** panel
defaults to **Local model** and shows whether the endpoint is reachable. If the model
is missing, pull it first or choose a smaller one:

```powershell
bun run llm:start -- -Model qwen2.5:0.5b
$env:LLM_MODEL = "qwen2.5:0.5b"
```

A 14B Q4_K_M model needs roughly 9-10 GB of weights and comfortable headroom for the
KV cache. On a 4 GB laptop GPU Ollama will offload part of the model to CPU and
generation will be slow. The harness is model-agnostic; use the target 14B model on
the target machine and a small model only for a fast smoke test.

### macOS / Linux

```bash
./scripts/local-llm.sh
export LLM_BASE_URL="http://127.0.0.1:11434/v1"
export LLM_MODEL="qwen2.5-coder:14b"
bun run dev
```

## llama.cpp instead of Ollama

Start `llama-server` with an OpenAI-compatible endpoint and the context size set on
the server:

```bash
llama-server -m qwen2.5-coder-14b-instruct-q4_k_m.gguf -c 8192 --port 8080
```

Then configure:

```powershell
$env:LLM_BASE_URL = "http://127.0.0.1:8080/v1"
$env:LLM_MODEL = "qwen2.5-coder-14b-instruct-q4_k_m"
```

Generation settings are part of each request: `temperature: 0`, `stream: false`,
`max_tokens: 700`, and a JSON response format. Context length belongs to the local
server (`OLLAMA_CONTEXT_LENGTH=8192` or llama.cpp `-c 8192`). Use
`LLM_JSON_MODE=json_schema` when the server supports strict structured outputs.

## Configuration

| Variable | Default | Purpose |
| --- | --- | --- |
| `AI_MODE` | `local` | `local` uses the harness; `tunnel` uses the Colab client. |
| `LLM_BASE_URL` | `http://127.0.0.1:11434/v1` | OpenAI-compatible base URL. A bare host gets `/v1`. |
| `LLM_MODEL` | `qwen2.5-coder:14b` | Model name sent to the endpoint. |
| `LLM_API_KEY` | unset | Optional bearer token for a local gateway. |
| `LLM_TIMEOUT_MS` | `180000` | One generation request timeout. |
| `LLM_MAX_TOKENS` | `700` | Output limit; proposals are short. |
| `LLM_TEMPERATURE` | `0` | Deterministic decoding. |
| `LLM_JSON_MODE` | `json_object` | `json_object`, `json_schema`, or `none`. |
| `LLM_MAX_RETRIES` | `3` | Retries after the first rejected answer, clamped to 3. |

Bun loads `.env` automatically. Copy `.env.example` to `.env` if you prefer a file.

## Run the harness from the command line

```powershell
# Deterministic audit only: no model call.
bun run harness -- "Test data/processes/P001.json" --dry-run

# Full local harness.
$env:LLM_BASE_URL = "http://127.0.0.1:11434/v1"
$env:LLM_MODEL = "qwen2.5:0.5b"
bun run harness -- "Test data/processes/P001.json"

# The optimal control case must make zero model calls.
bun run harness -- "Test data/processes/P003.json"
```

The CLI prints the result plus `harness.model_calls`, `harness.retries`,
`harness.fallbacks`, and `harness.signal_count`. It exits with `1` when a safe
fallback was used, so a smoke script can catch degraded output.

## HTTP path used by the UI

```text
GET  /api/ai/config          -> { mode, tunnelUrl, tokenConfigured, local: { baseUrl, model } }
PUT  /api/ai/mode            -> { mode: "local" | "tunnel" }
GET  /api/ai/local/status    -> reachability, configured model, available models
POST /api/ai/analyze         -> 202 { job_id } (queued, one worker)
GET  /api/ai/status/:job_id  -> pending | completed | failed
```

Local jobs run in one in-memory worker. P003 completes without a model call. Jobs and
results disappear when the backend restarts.

## Test

```powershell
bun run test
bun run typecheck
```

The backend test suite covers:

- strict process schema and deterministic P001/P003 diagnosis;
- zero calls for P003;
- one request per P001 signal;
- invalid JSON, schema violations, policy violations, and retry feedback;
- the three-retry limit and safe fallback;
- `manual_only` and `human_review` enforcement;
- unreachable and non-retryable endpoint errors;
- the OpenAI-compatible request shape, model listing, and timeout;
- the full HTTP submit/status path for P001 and P003.

The tests use a local fake OpenAI-compatible server. They do not require Ollama, a
GPU, or a model download, so they run in CI.

## Privacy and limits

- Local mode sends the selected JSON process to the endpoint configured in
  `LLM_BASE_URL`. It does not use the Colab tunnel or any cloud AI service.
- The endpoint and model are trusted operator choices. A remote URL in
  `LLM_BASE_URL` would leave the machine; the UI shows the exact URL it will use.
- Proposals contain editable hypotheses as text, not measured savings. The To-Be
  calculator does not change time until the analyst edits the time fields.
- BPMN import remains available for the graph and the Colab path. Local model
  analysis requires the supplied JSON process format with timing fields.
- No process, job, or result is persisted.

## Acceptance mapping for the local-AI issue

| Requirement | Where |
| --- | --- |
| Local Ollama/llama.cpp OpenAI endpoint, target 14B Q4_K_M, context and generation settings | `scripts/local-llm.ps1`, `.env.example`, this document |
| `isOptimal` short-circuit with empty `step_overrides` | `runLocalHarness()` and the P003 tests |
| One structured request per diagnostic signal | `buildProposalMessages()` and `harness.test.ts` |
| Schema and `automation_policy` checks | `proposal.ts`, policy tests |
| At most three retries with feedback, then safe fallback | `runLocalHarness()`, fallback test |
| Signal, policy, technology, limitation, assumptions, human control linked in the UI | `packages/frontend/src/App.tsx` |
| P003 has no fabricated proposals | P003 unit and HTTP tests |
| End-to-end coverage | `test/server.test.ts` plus the UI typecheck/build |
