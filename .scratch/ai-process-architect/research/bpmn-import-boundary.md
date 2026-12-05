# BPMN import boundary research

## Recommendation

Import **BPMN 2.0.2 XML** (`.bpmn`/`.bpmn20.xml`) using the OMG BPMN model namespace and conformance schema. Treat the XML semantic model as authoritative; accept optional BPMN DI only for layout hints, and let the app lay out diagrams when DI is absent. OMG publishes the normative 2.0.2 specification and its machine-readable BPMN, BPMN-DI, DI, and DC schemas from the same standard page. [OMG BPMN 2.0.2 specification and schemas](https://www.omg.org/spec/BPMN/2.0.2/About-BPMN/)

Keep the existing JSON route as-is: validate against `Test data/process.schema.json`, preserve the supplied `steps` order and one-successor `next_steps`, and continue using the published linear formulas in `Test data/CALCULATION_RULES.md`. Do not convert a branching BPMN graph into this JSON shape: that would drop gateway semantics or violate the supplied schema and public acceptance tests. Normalize both formats into a shared internal process graph if useful, but preserve a JSON-specific adapter/serializer and its linear calculation path. This separation is a project-specific design inference from the local schema and rules, not a BPMN requirement.

## MVP element subset

Accept one executable/modeling `bpmn:process` with one `startEvent`, one `endEvent`, zero or more atomic `task` elements, `sequenceFlow` edges, and **data-based exclusive gateways** (`exclusiveGateway`) for decision splits and merges. Allow a user task subtype only where useful for preserving task labels; represent a process activity as a step and preserve task IDs, names, documentation, and incoming/outgoing flow IDs. The OMG specification defines a Task as an atomic activity, Sequence Flow as the order between flow elements, and a diverging Exclusive Gateway as an alternative-path decision where only one path is taken for a process instance. [OMG BPMN 2.0.2, Sequence Flow and Exclusive Gateway](https://www.omg.org/spec/BPMN/2.0.2/PDF/#page=289)

Require a connected, acyclic, single-entry/single-exit control-flow graph, with each exclusive split’s outgoing paths represented by sequence flows. Preserve each sequence-flow ID, label/name, condition-expression text, and default-flow reference. OMG defines a sequence flow as a directed edge with one source and one target; it may carry a condition expression, while exclusive-gateway evaluation chooses one outgoing branch, with a default flow for the no-condition-true case. [OMG BPMN 2.0.2, Sequence Flow](https://www.omg.org/spec/BPMN/2.0.2/PDF/#page=97), [OMG BPMN 2.0.2, Exclusive Gateway](https://www.omg.org/spec/BPMN/2.0.2/PDF/#page=289)

Treat condition expressions as **preserved opaque labels**, not as probabilities or code to execute. The analyst supplies branch probabilities (or a named scenario assumption) separately when branch-weighted metrics are requested; validate that probabilities for the mutually exclusive outgoing alternatives are in `[0,1]` and sum to 1. This probability policy is an application decision: BPMN conditions define routing predicates, not occurrence probabilities. For each task, carry editable processing and waiting minutes, action category, role, and automation policy in namespaced `extensionElements` (or ask the analyst to supply missing values). Do not silently infer these domain measurements from BPMN labels. The sample JSON fields and their meanings are defined in `Test data/FIELD_GUIDE.md`.

To-Be is a scenario overlay keyed by BPMN element IDs. It may change task technology and supported timing assumptions while retaining the same node IDs, edge IDs, gateways, conditions, and graph connectivity. BPMN decision and merge structure remains intact in both diagrams. A proposed graph edit should be a separate feature because local To-Be rules explicitly prohibit changing the As-Is graph.

## Defer or reject

Reject unsupported constructs with an error naming the offending BPMN element ID and type; never silently flatten or ignore them. For the first prototype, explicitly defer parallel, inclusive, complex, event-based, and parallel-event-based gateways; loops/cycles and standard/parallel multi-instance activities; embedded or call activities/subprocesses; boundary/intermediate events; event-triggered behavior; collaborations/pools with message flows; and choreography/conversation constructs. Parallel gateways create and synchronize parallel paths, which require concurrency-aware timing semantics. Inclusive gateways can activate a subset of paths and have synchronization behavior; a linear sum or simple branch probability is not enough. [OMG BPMN 2.0.2, gateway types and parallel semantics](https://www.omg.org/spec/BPMN/2.0.2/PDF/#page=31), [OMG BPMN 2.0.2, inclusive and parallel gateways](https://www.omg.org/spec/BPMN/2.0.2/PDF/#page=292)

Also reject malformed or ambiguous supported-subset models: duplicate/missing IDs, dangling sequence flows, multiple starts/ends (unless later deliberately supported), unreachable nodes, cycles, unsupported gateway types, missing default where branch resolution requires a fallback, and condition flows from unsupported activity types. Preserve XML extensions you do not understand only if round-trip preservation is implemented; otherwise report that they are ignored or unsupported before import. These validation rules are pragmatic importer policy, not requirements that OMG places on all BPMN models.

## Compatibility and calculation boundary

The public JSON fixtures (P001–P003) and schema are specifically linear. P001 expects 6 steps/5 edges; its example To-Be retains those steps and edges. The local rules state that all steps run once in sequence and that branching, loops, parallel paths, and rework are excluded from baseline calculation. Therefore BPMN import may add a new graph-capable path, but it must not alter those JSON validations, calculations, IDs, arrays, or expected public results. Branch-aware expected active work and cycle-time formulas need a separate decision: expected labor can use explicit visit probabilities, while cycle time through mutually exclusive branches is a probability-weighted path duration; neither should be represented as the existing linear “sum every step” formula. This distinction is a modeling recommendation inferred from the local metric definitions and BPMN control-flow semantics; branch-aware KPI semantics belong in a separate decision/ticket.

## Source notes

- [OMG BPMN 2.0.2 specification and normative machine-readable files](https://www.omg.org/spec/BPMN/2.0.2/About-BPMN/) — version, normative PDF, BPMN20.xsd and DI-related schemas.
- [OMG BPMN 2.0.2 specification PDF](https://www.omg.org/spec/BPMN/2.0.2/PDF/) — clauses on Sequence Flow, conditional/default flow, exclusive gateways, and the other gateway semantics.
- Local contract: `Test data/process.schema.json`, `Test data/FIELD_GUIDE.md`, `Test data/CALCULATION_RULES.md`, `Test data/TO_BE_RULES.md`, `Test data/TESTS_PUBLIC.md`, and `Test data/processes/P001.json` through `P003.json`.

## Repository note

This workspace has no Git repository or remote (`git rev-parse --show-toplevel` fails), so no research branch or push could be created. The report and resolved ticket are saved locally.
