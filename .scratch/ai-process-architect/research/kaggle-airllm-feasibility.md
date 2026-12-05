# Kaggle + AirLLM feasibility for the local process app

Research checked: 2026-12-04

## Answer

**Feasible as an optional, manually assisted demo; not a dependable live inference service that the local app can call directly.** Kaggle documents interactive remote notebook sessions, selectable GPU/Internet settings, bounded session time, and versioned notebook outputs. It does not document a stable public HTTP inference endpoint for an interactive notebook session. AirLLM can lower GPU memory needs by streaming layer weights from disk and optionally compressing weights, but this trades VRAM pressure for disk reads and does not make model download, checkpoint splitting, disk capacity, or latency disappear.

For the hackathon boundary, keep the local app and its deterministic analysis fully usable on their own. Offer AI as an explicitly user-triggered step: show the exact process summary/prompt to be shared, let the user copy it into a prepared Kaggle notebook, run a compact public model, then paste/import the structured result back into the local app. Use synthetic or approved demo process data. Avoid presenting a persistent one-click Kaggle-backed web-app integration as a supported capability. A tunnel or custom relay might be engineered, but neither a stable Kaggle inbound route nor session availability is established by the documented notebook workflow.

## Confirmed from primary sources

### AirLLM setup, loading, and quantization

- AirLLM's current README installs with `pip install airllm`; its `AutoModel.from_pretrained(...)` accepts a Hugging Face model ID or local path. On first inference, it decomposes the source checkpoint into layer-wise files and needs sufficient cache disk space. [AirLLM README: Quickstart](https://github.com/lyogavin/airllm#quickstart)
- The README's v2+ `compression='4bit'` or `'8bit'` option requires `bitsandbytes`. AirLLM describes this as **weight** compression used to reduce loading size; its explanation distinguishes it from conventional quantization of weights and activations. It does not promise that arbitrary model plus prompt fits a particular Kaggle machine. [AirLLM README: Model Compression](https://github.com/lyogavin/airllm#model-compression---3x-inference-speed-up)
- Current release notes say 4/8-bit compression applies to weight matrices; 1-D tensors (norm weights, biases, scalars) remain full precision. [AirLLM releases](https://github.com/lyogavin/airllm/releases)
- AirLLM's current README advertises tiny-VRAM models, but the examples involve particular models, implementations, or dependencies; for example Qwen3.8-Flash-Next calls for a Transformers build from GitHub and about 360 GB checkpoint disk. These examples show why advertised VRAM alone is not a sufficient feasibility test. [AirLLM README](https://github.com/lyogavin/airllm)

### Kaggle session resources and persistence

- Kaggle's current notebook documentation lists 4 CPU cores, 30 GB system RAM for CPU sessions, and (for its published GPU configurations) either one P100 or two T4s with 29 GB system RAM. It says GPU capacity can be queued when busy. The same document lists up to 20 GB automatically saved `/kaggle/working` output, plus scratch space outside that directory that is not saved beyond the current session. [Kaggle Notebooks documentation](https://www.kaggle.com/docs/notebooks)
- Kaggle says notebook outputs in `/kaggle/working` can be reused by attaching a prior notebook as input; a "Save & Run All" version runs from a clean session and saves code, logs, outputs, and metadata. Thus model artifacts in scratch/cache are not durable across session loss, while only saved notebook output has the documented reuse path and the 20 GB cap. [Kaggle Notebooks documentation](https://www.kaggle.com/docs/notebooks)
- Kaggle publishes conflicting session ceilings: notebook docs state 12 hours for CPU/GPU sessions (9 for TPU), while its GPU tips page says up to 9 hours per individual session and up to 30 GPU hours per week. Plan around the lower published figure for GPU runs and inspect the account's live quota/session UI before the demo. [Kaggle Notebooks documentation](https://www.kaggle.com/docs/notebooks), [Kaggle GPU tips](https://www.kaggle.com/page/GPU-tips-and-tricks)
- Official notebook docs describe internet as a session option and say it must be enabled for standard `pip`/GitHub dependency installation. Internet access permits downloading external packages/models and making API calls. Kaggle account settings and notebook run configuration are therefore prerequisites for downloading AirLLM and model weights in-session. [Kaggle Notebooks documentation](https://www.kaggle.com/docs/notebooks)
- Kaggle's official Python container repository confirms notebooks run in Kaggle's cloud Docker environment, separate from a user's local machine. [Kaggle/docker-python](https://github.com/Kaggle/docker-python)

## What varies by account or session

- **GPU access and allowance:** free GPU availability is queue-limited, and Kaggle exposes usage/quota in account/session UI. Published weekly GPU hours and maximum per-session time are not consistent across the two official pages noted above. Any added allowance tied to a promotion/account must be treated as account-specific, not part of the free baseline.
- **GPU type and actual usable VRAM:** docs enumerate P100 and T4 x2 configurations, but do not guarantee which is assigned to a specific session. Verify with `nvidia-smi` and a small smoke run in the actual account.
- **Internet setting and restrictions:** the notebook setting can be switched, and competition contexts can require internet off. New notebook defaults or account eligibility can change; confirm the setting in the actual notebook. If off, install dependencies and retrieve public weights ahead of time through an allowed Kaggle input/artifact path.
- **Scratch disk headroom and throughput:** docs identify unsaved scratch space but publish no stable scratch capacity or throughput guarantee. AirLLM's download/splitting path may need room for downloaded and transformed checkpoints. The 20 GB saved-output limit is not a claim that scratch has only 20 GB, nor that enough scratch will always be allocated.
- **Model compatibility/startup time:** AirLLM documents model support and dependencies, but exact support depends on the selected model, Transformers/model code versions, and checkpoint format. Download and layer splitting can dominate a short demo; the current sources do not establish warm-start latency on Kaggle.

## Local web-app workflow boundary

The notebook is a remote, time-bounded Jupyter session. Kaggle documents connecting external notebook editors to its Jupyter server as an experimental notebook-editor feature, but this is an editor/session connection, not a local app inference API. The notebook documentation does not specify a stable inbound address, authentication/API contract, session keepalive, or browser-origin policy for a local web application. Consequently:

1. **Supported and demoable:** prepare a notebook that loads AirLLM and a small public model; user submits a minimized process summary and prompt through notebook cells; inference produces constrained JSON; user imports/pastes that response into the local UI. Keep inference optional and disclose exactly what is sent.
2. **Do not promise:** direct local-app-to-Kaggle calls, continuous availability, quick cold starts, stable internet/GPU assignment, or private-data handling. A developer-built tunnel/relay would be outside Kaggle's documented notebook contract and requires separate security and reliability work.
3. **Fallback:** if GPU, internet, download, model load, or quota is unavailable, skip AI and continue with deterministic local analysis and hand-authored/demo proposals. This matches the prototype requirement that local UI and calculations remain useful without the agent.

A small ungated model (roughly 1–3B parameters) with a short input/output cap is a sensible **candidate for a smoke-tested demo**, not a source-confirmed guarantee. Pin an AirLLM/model/Transformers combination and run a complete cold-start rehearsal on the target account. If download/split time or storage exceeds the demo window, put model artifacts in an approved Kaggle input and limit the AI feature to a prerecorded/imported response.

## Blockers and conclusion

There is no source-level blocker to trying a compact AirLLM inference in a free Kaggle notebook. The blockers are to the stronger interpretation of a seamless local app that calls Kaggle on demand: no documented inference endpoint, ephemeral session state, uncertain GPU quota/type/queue, and unguaranteed disk headroom/startup time. **Decision: proceed only with a manual notebook handoff for the demo, with local deterministic behavior as the reliable path.**

## Workspace note

This workspace has no Git repository metadata or configured remote (`git status` and `git remote -v` report that it is not a repository). The report and issue resolution were saved locally; creating a research branch or pushing the work was unavailable.
