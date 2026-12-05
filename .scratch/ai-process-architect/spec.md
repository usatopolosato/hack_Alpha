# AI Process Architect — prototype specification

## Goal

Give process analysts a local web app that imports a business process, makes the As-Is flow and evidence visible, surfaces potential problems, and lets them compare an editable To-Be scenario with transparent formulas. AI analysis is optional; the local process model and calculations remain usable without it.

## First user and demo

- First user: an analyst exploring a generic business process.
- Delivery: runnable local TypeScript web app started with Bun.
- Process sources: the supplied JSON format and a constrained BPMN 2.0.2 XML subset.
- First outcomes: expected processing and waiting time, cycle time, labor hours/cost, capacity, and rework where the input supports the calculation.

## Process model and scenarios

- Support start/end events, tasks, sequence flows, and exclusive decision branches; preserve IDs and graph structure in the To-Be scenario.
- Keep the supplied JSON cases and their existing formulas compatible.
- Model To-Be edits as an overlay on the imported As-Is baseline. Users can select from an editable technology catalogue and edit stage parameters and effect assumptions.
- Use explicit branch probabilities as assumptions for expected-value calculations. Reject or clearly defer unsupported BPMN constructs whose semantics are not implemented.
- Show formulas, source values, and editable assumptions beside every projected effect. Never present an unmeasured improvement as a guaranteed saving.

## Analysis and recommendations

- An issue links to a process signal and observed evidence.
- A proposal names an improvement method and technology or manual option, links to the issue and step, explains fit and limitations, and states required human control.
- Numeric effects are local, editable hypotheses; the model must not invent measured savings.
- Respect manual-only and human-review policies. “No material issue” and “no change” are valid outcomes.

## Optional Google Colab AI path

- Keep the TypeScript UI local. Google Colab runs the inference service and model only.
- Default model: `unsloth/Meta-Llama-3.1-405B-Instruct-bnb-4bit`, loaded with `airllm.AutoModel.from_pretrained`, tokenizer input, `generate`, and tokenizer decoding. Keep the model ID configurable.
- Use AirLLM 3.3.0 or later. This checkpoint is already quantized to bitsandbytes 4-bit, so do not apply AirLLM compression a second time.
- Expose a queued submit/status API so slow model startup and generation do not hold a long HTTP request open.
- Use a free Cloudflare Quick Tunnel. The local app accepts the current URL and session token at runtime or from environment variables.
- Before sending, disclose that the complete selected process document goes to the external Colab session; require an explicit analyst action.
- Keep jobs in memory, show runtime errors, and leave the deterministic/local scenario available if AI is disconnected or fails.

## Resource and deployment constraint

AirLLM reports streaming Llama 3.1 405B with about 8 GB VRAM. The selected Hugging Face checkpoint is about 216 GB, and AirLLM may need temporary disk space while splitting it. Colab disk capacity varies by runtime, so the notebook reports available space and a live cold-start rehearsal is still required. Keep the model configurable if a chosen runtime cannot stage the checkpoint.

## Acceptance criteria

- The local app starts with Bun and can import both supported formats without changing the supplied JSON contract.
- The analyst can inspect an immutable As-Is graph and edit a structurally matching To-Be scenario.
- Supported branches produce documented expected-value calculations from explicit probabilities; invalid/missing assumptions are surfaced.
- Comparison shows baseline and scenario values for supported time, labor, capacity, and rework metrics, with formulas and assumptions visible.
- Each diagnosis/proposal cites its signal/evidence, method, rationale, limitation, and controls; uncertain numeric effects remain editable assumptions.
- AI submission is optional, requires disclosure, uses an async Colab job flow, and turns valid model output into reviewable proposals.
- A disconnected or under-resourced Colab session does not disable import, local analysis, or To-Be comparison.

## References

- [AirLLM releases](https://github.com/lyogavin/airllm/releases) — model support and upstream resource notes.
- [Llama 3.1 405B quantized model](https://huggingface.co/unsloth/Meta-Llama-3.1-405B-Instruct-bnb-4bit) — checkpoint files and license.
- [BPMN 2.0.2](https://www.omg.org/spec/BPMN/2.0.2/).
- Existing project decisions and process research are indexed in `map.md`.
