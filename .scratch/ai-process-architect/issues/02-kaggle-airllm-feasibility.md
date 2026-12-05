# Verify Kaggle and AirLLM runtime feasibility

Type: research
Status: resolved

## Question

Can the linked AirLLM project run a quantized model within current Kaggle free notebook limits and support the intended local-web-app workflow? Establish the current resource, networking, persistence, setup, and inference constraints from primary sources, then identify a viable demonstration boundary or any blockers.

## Answer

A compact AirLLM inference is feasible to try in a free Kaggle notebook, but not guaranteed for every account/session. AirLLM streams checkpoint layers from disk to reduce VRAM pressure; optional 4-bit/8-bit weight compression requires `bitsandbytes` and doesn't eliminate the disk and startup costs of downloading and splitting a model. Kaggle lists GPU notebooks, 29 GB system RAM, up to 20 GB saved `/kaggle/working` output, and ephemeral scratch; the per-session limit is inconsistent across Kaggle's official pages (12 hours in notebook docs versus 9 hours in GPU tips), and GPU availability is queue-limited. Check the target account's current quota, accelerator, internet setting, and disk space before the demo.

There is no documented Kaggle notebook inference API or stable inbound route for a local web app. Use a manual handoff: disclose and copy a minimized process summary into a prepared notebook, run a small public model with short token limits, then import/paste its structured result into the local app. Keep deterministic local analysis available if GPU, network, startup, or quota fails. Treat the compact-model choice as requiring a full cold-start rehearsal, not as guaranteed by documentation.

The full source review, account/session variability, interaction boundary, blocker assessment, and citations are in [the research report](../research/kaggle-airllm-feasibility.md). No research branch/push was available: this workspace has no Git repository metadata or remote.
