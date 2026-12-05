# AI Process Architect prototype

## Destination

A runnable local web app for process analysts that preserves the supplied JSON MVP contract and also imports BPMN 2.0 processes with branches. It visualizes As-Is and To-Be, offers explainable improvement proposals with optional Kaggle/AirLLM analysis, and compares outcomes through transparent formulas and editable assumptions.

## Notes

- Domain: AI-assisted business-process analysis and scenario comparison. Read the root `GLOSSARY.md` and the supplied `Test data/` package before product decisions.
- The `Test data/` public JSON cases and formulas are compatibility requirements; added BPMN and branching support must not change their results.
- The local UI and deterministic calculations must remain useful without the AI agent. Before AI inference, disclose that the selected process representation will be sent to Kaggle.
- The AirLLM/Kaggle research found no documented stable inference endpoint. This prototype deliberately tests the user's requested Quick Tunnel as a temporary, best-effort relay; it does not change that reliability finding.
- The To-Be graph preserves the As-Is structure. Technology selection and parameter edits are scenario changes, not graph edits.
- Follow the `wayfinder`, `domain-modeling`, `research`, and `prototype` skills as applicable. This map plans the build; implementation starts after its decisions are resolved.
- Active tracker: GitHub Issues in `usatopolosato/hack_Alpha`. Existing `.scratch/` map and research files are the local planning history; new issues should be created in GitHub.

## Decisions so far

- [Establish BPMN 2.0 import boundary](issues/01-bpmn-import-boundary.md): use BPMN 2.0.2 XML with tasks, sequence flows, and exclusive gateways; preserve the supplied JSON path and its linear formulas.
- [Verify Kaggle and AirLLM runtime feasibility](issues/02-kaggle-airllm-feasibility.md): a compact quantized model is feasible to try, but GPU, storage, startup, and session limits vary; Kaggle documents no stable notebook inference endpoint.
- [Find evidence for improvement methods and technology fit](issues/03-methods-and-technology-evidence.md): tie diagnoses to observed signals and named methods; keep numeric effects as explicit hypotheses and honor human-review/manual-only rules.

## Not yet specified

- The BPMN serialization and supported constructs, including branch probability inputs and treatment of loops or parallel paths.
- The branch-aware formulas and how capacity and rework are represented beyond the supplied linear KPI rules.
- The evidence standard and selection rubric for diagnosis methods and technology recommendations.
- The precise technology catalogue, defaults, and editable effect assumptions.
- The AirLLM model/runtime, Kaggle resource fit, local-to-Kaggle connection, data handling, and failure behavior.
- The first demo process for each import path, recommendation review flow, and As-Is/To-Be comparison layout.
- Packaging, launch instructions, and any limits needed for the hackathon demonstration.

## Out of scope

- Replacing or weakening the supplied JSON MVP contract and its public checks.
- CSV support, a general graph editor, training a custom model, paid API requirements, or production-grade deployment/security work.
- Treating estimated labor savings as ROI or as guaranteed outcomes.
