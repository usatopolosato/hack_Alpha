# Shape the optional Colab AI review flow

Type: prototype
Blocked by: 02, 05

## Question

How should an analyst configure or launch optional Google Colab/AirLLM analysis, see exactly what process data will be sent, review AI findings and proposals, and handle a missing session token, unavailable runtime, or failed inference while retaining deterministic no-AI analysis?

## Comments

- Prototype reference: [`PROTOTYPE.md`](../../../PROTOTYPE.md), [`packages/backend`](../../../packages/backend), [`packages/frontend`](../../../packages/frontend), and [`inference/inference_server.py`](../../../inference/inference_server.py).
- The requested Quick Tunnel path is implemented as an in-memory async job queue with a session token, a local proxy, disclosure modal, four-second polling, and local To-Be edits. It is still an unverified experiment: the Colab notebook has not been run from this workspace, and runtime reachability/model startup need a live session. Keep this ticket open until that flow is tried.
