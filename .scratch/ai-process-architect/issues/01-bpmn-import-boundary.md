# Establish BPMN 2.0 import boundary

Type: research
Status: resolved

## Question

Which BPMN 2.0 serialization and subset of elements should the prototype support so that it can import task flows and decision branches, preserve structure for To-Be, and keep the supplied JSON linear cases unchanged? Identify unsupported constructs that should be rejected or explicitly deferred.

## Answer

Support BPMN 2.0.2 XML with a narrow semantic subset: one start and end event, atomic tasks, sequence flows, and data-based exclusive gateways for alternative branches/merges. Preserve element IDs, labels, condition expressions and default-flow links; collect branch probabilities as explicit scenario assumptions because BPMN conditions do not encode probabilities. Store process-specific times and roles as app metadata/extension elements. Keep BPMN as a graph and To-Be as an ID-keyed overlay; do not flatten branches into the existing JSON `steps`/`next_steps` contract. The JSON adapter and its linear formulas and fixtures remain unchanged.

Reject unsupported constructs explicitly, especially cycles/loops, parallel or inclusive gateways, multi-instance tasks, subprocesses, event-based behavior, and collaborations/message flows; these require calculation semantics beyond the supplied linear KPI rules. Full rationale and OMG/local citations: [BPMN import boundary research](../research/bpmn-import-boundary.md). No Git repository or remote is present, so the report and resolution are local; no research branch/push could be created.
