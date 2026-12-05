# AI Process Architect prototype

See [README.md](README.md) for the current Russian launch guide and [docs/MODEL_SELECTION.md](docs/MODEL_SELECTION.md) for the model decision.

The local React/TypeScript editor keeps As-Is separate from To-Be and calculates linear KPI. A local Bun backend proxies token-authenticated requests through a temporary Cloudflare tunnel to Colab. The AI runtime uses Qwen3-4B-Instruct-2507 with Transformers and validates result references and automation policies. It does not invent or automatically apply numeric savings.

START.cmd starts local servers and watches session downloads. The generated one-cell notebook installs dependencies, loads the model, starts the API/tunnel, and downloads connection metadata. Google sign-in, notebook upload/run and GPU selection remain user steps; file download permissions may need approval. Results and configurations are in memory. Public synthetic data only.

Graph visualization, scenario import, full To-Be editor validation, context editing and offline analysis remain incomplete. See docs/PRESENTATION_PLAN.md. Colab resource allocation and tunnel uptime are not guaranteed. The current implementation is a local hackathon demonstration, not a production banking system.
