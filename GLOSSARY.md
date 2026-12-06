# Glossary

- **Process**: a business workflow represented by ordered steps and the connections that determine how a case moves through them.
- **Step (stage)**: one unit of work in a process, with an action, responsible role, timing, and automation policy.
- **As-Is**: the immutable baseline process and its original parameters as imported.
- **To-Be**: a comparison scenario that preserves the process structure and applies explicit technology choices or parameter changes to steps.
- **Improvement proposal**: a recommendation that links an observed process signal to a named improvement method and a proposed step-level change.
- **Effect hypothesis**: an explicit assumption about how a To-Be change affects processing or waiting time. It is not a measured or guaranteed outcome.
- **Diagnostic signal**: a threshold violation derived deterministically from step timing or error rate; it is the only starting point for a model proposal.
- **Local LLM harness**: the orchestration that turns one diagnostic signal into one structured request, validates the answer against schema and automation policy, retries rejected answers with feedback, and falls back safely.
- **Safe fallback**: a visible no-change recommendation that assumes no time or cost effect because the model did not produce a valid proposal.
- **Comparison context**: the shared monthly volume and hourly cost used to calculate both As-Is and To-Be metrics.
