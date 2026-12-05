# Methods and technology fit for explainable process diagnosis

## Scope and evidence boundary

The supplied fields support a transparent screening and scenario tool, not a causal diagnosis or a forecast of realized savings. The supplied package says its processes and values are synthetic. `processing_min`, `waiting_min`, `error_rate`, `action_type`, `role`, and `automation_policy` are therefore observed input fields in the exercise; the proposed links from those fields to a root cause, chosen technology, or future effect remain hypotheses unless independently validated.

This distinction follows established improvement practice. The US EPA describes value stream mapping as documenting a current state and using it to identify opportunities and plan a future state; its Lean Government guide explicitly records time per step, wait time, and delays. ASQ's DMAIC method establishes a trustworthy baseline before analysis, looks for root causes rather than symptoms, evaluates potential solutions, and sets up controls. Those methods support explaining a *signal* and proposing investigation; they do not justify assuming a particular technology will reduce the signal.

## Suitable diagnosis methods

### Current-state and value-stream analysis

Use the supplied ordered steps and active/waiting minutes as a small current-state map. Show per-step values alongside process totals. Waiting and processing should stay separate: waiting contributes to cycle duration, while active minutes are the exercise's basis for labor hours and labor cost. A long wait is a cycle-time signal, not proof that the step is a bottleneck or that automation will remove the wait. Validate the reason for the delay (queue, handoff, external dependency, approval window, batch schedule, or other cause) with process owners and timestamp/queue data before setting a future waiting value.

This is consistent with EPA's VSM guidance: map the current flow, highlight delays and waste, then create a future state with the team. The map is a collaborative diagnosis aid, not an automatic causal model.

### DMAIC / root-cause follow-up

Use DMAIC as the evidence discipline for moving from signal to intervention:

1. **Define:** agree the customer or control requirement, problem scope, and what constitutes an unacceptable delay or defect.
2. **Measure:** validate the definitions, collection method, denominator, time window, and baseline. The provided sample lacks those details for `error_rate` and does not provide distributions, case mix, or target/SLA thresholds.
3. **Analyze:** investigate whether the observed time/error pattern is driven by the step, upstream inputs, rework, policy, capacity, or another cause. A high `error_rate` can prioritize review, but cannot identify its cause by itself.
4. **Improve:** compare candidate interventions to the confirmed cause; treat any parameter change in To-Be as an explicit scenario assumption.
5. **Control:** define owner, monitoring measure, review cadence, and rollback/escalation conditions if the change is implemented.

ASQ specifically lists validated measurement/baselines, process mapping, Pareto analysis, root-cause analysis, and FMEA among DMAIC tools. For this MVP, a ranked list by measured minutes or supplied error rate can be presented as a *screening priority*. Avoid calling it a Pareto/root-cause result without event counts and validated data.

## What the available signals can and cannot support

| Supplied signal | Defensible explanation | What is not established by this field alone |
|---|---|---|
| `processing_min` | Recorded active time per instance; contributes to the defined active-time and labor calculations. A conspicuously large value relative to other steps is a candidate for observation or redesign. | Whether the work is waste, necessary judgment, machine time, or reducible; whether a technology will lower it. No user-defined threshold or benchmark is supplied. |
| `waiting_min` | Recorded non-active wait per instance; contributes to cycle duration. It can identify where to ask about queues, handoffs, schedules, or dependencies. | The cause, controllability, service-level impact, capacity constraint, or effect of changing active work. Waiting reduction must be separately stated and justified. |
| `error_rate` | A supplied diagnostic proportion that can flag a step for data-quality or process investigation. | Error count, sample size, error severity/type, rework minutes, causal mechanism, or labor impact. Do not multiply processing time by `(1 + error_rate)` or treat it as a guaranteed automation benefit. |
| `action_type` | A coarse description of work that can help explain a candidate class (for example, `rule_check` suggests checking whether an explicit deterministic rule exists). | Whether rules are stable, inputs structured, exceptions rare, documents machine-readable, or judgment safely codifiable. |
| `role` | Context about who currently performs the step; `Сервис` is a role value in this dataset. | Whether service runtime equals human effort or can be monetized in a real business case. Dataset calculation rules count it only for the educational calculator. |
| `automation_policy` | A hard constraint for recommendations: `allow` permits but does not require automation; `human_review` requires named human review/control for automated proposals or outputs; `manual_only` forbids automating execution. | A quality/risk approval, proven feasibility, or permission to change the policy. Do not infer policy from job title or action type. |

## Technology-fit rubric

Treat technology choices as ranked candidates with an explanation, limitation, and validation question. The rules below are a conservative mapping from the available fields and the case constraints, not evidence of realized gains.

- **`manual` / `none`:** valid outcomes when no material issue is demonstrated, the step is human judgment/approval that should remain manual, or available data do not establish a safe, feasible intervention. For a process like the supplied already-optimized example, an explicit “no material change recommended on current evidence” is more explainable than a forced automation proposal. If `manual_only` applies, select only `manual` or `none`; do not reduce its active time by claiming execution automation. A separate wait change is possible only as an organizational hypothesis with its own rationale.
- **`rules_api`:** consider for a step such as `rule_check` only after confirming the rule is explicit, stable, testable, and its inputs/outputs can be accessed reliably. It is a candidate for deterministic logic, not a conclusion derivable from the enum.
- **`template_automation`:** consider for repeatable notifications or reporting only after confirming fixed content, trusted source fields, and exception handling. The label `notification` or `reporting` alone does not establish those conditions.
- **`rpa`:** the US GAO describes RPA as interacting with existing applications to automate routine, rules-based tasks by mimicking user interactions. Thus, consider it only when work is both routine/rules-based and interface-bound, with a stable UI and manageable exceptions. The provided fields do not reveal interface stability, so this is a follow-up question, not an automatic mapping from `data_entry` or `data_lookup`.
- **`ocr_llm_human_review` / `llm_assistant`:** consider for document analysis or language-heavy support where unstructured inputs create a confirmed need, and keep the result advisory or reviewed where policy requires. Validate against representative documents and expected conditions, document failure modes, and specify who checks/accepts/corrects output. `document_analysis` alone does not tell us document format, quality, variability, privacy constraints, or acceptable error rates.
- **`classic_ml`:** do not recommend solely from a high error rate or action label. First confirm a prediction/classification problem and availability of suitable, representative, labeled historical data, define error costs and acceptance thresholds with stakeholders, then validate performance under intended use and monitor it. No training data or prediction target is provided here.

The NIST AI RMF is a useful authoritative evaluation lens for AI candidates: validity/reliability, safety, security/resilience, accountability/transparency, explainability/interpretability, privacy, and fairness should be considered in context. It says intended use, risks, impacts, costs, and benefits inform whether AI is appropriate or necessary; this supports choosing a simpler deterministic or manual option when AI adds no evidenced value. A model recommendation should disclose its input signal, intended task, limits, and evaluation evidence rather than dressing a hypothesis as a fact.

## Human-review and policy constraints

Honor the exercise's `automation_policy` as a non-negotiable scenario constraint. For `human_review`, specify a concrete control in `human_control`: for example, the accountable role, what evidence is reviewed, how the person can reject/correct/escalate, and whether approval occurs before the result is committed or communicated. A generic “human in the loop” label is not an operational control. Do not silently change the original policy in To-Be.

NIST's AI RMF human-AI appendix recommends defining and differentiating human roles and responsibilities; it also notes that human-AI configurations range from manual to autonomous, context can be lost when complex human activity is reduced to measurable quantities, and interactions may produce different results. Its AI RMF guidance supports testing and monitoring in expected conditions, documenting limitations, and providing human intervention when appropriate. For higher-impact use, determine the relevant domain, legal, privacy, and risk requirements with the responsible organization; the sample fields cannot resolve those requirements.

For any AI-assisted step, a usable review arrangement should therefore identify (1) a trained reviewer with decision authority, (2) the specific output and source information to check, (3) the action required on uncertainty or mismatch, (4) logging and escalation/override paths, and (5) ongoing measurement of errors, overrides, and review outcomes. This control design is a recommendation synthesized from NIST's role, oversight, documentation, and monitoring guidance; it is not supplied in the dataset and must be confirmed by the process owner.

## Effect assumptions and no-change result

Never assign a numerical processing or waiting reduction from the supplied data alone. The dataset explicitly treats To-Be values as user/model hypotheses, requires a written assumption for each changed time, and says waiting reductions are independent of processing reductions. Keep the As-Is snapshot immutable; use only the published formulas for any scenario comparison. Present scenario deltas as conditional arithmetic, not measured outcomes, ROI, or a commitment. Implementation, service, licensing, review, and operating costs are outside the supplied gross labor-saving calculation unless separately estimated.

A recommendation may be `none` or unchanged when there is no verified problem against a stated target, the signal is too weak or incomplete to identify a cause, a technology's prerequisites are unknown, the step is governed by `manual_only`, or a proposed control cannot be made adequate. Record the reason and the evidence gap. This is compatible with DMAIC's define/measure/analyze discipline and with context-based selection under NIST's AI RMF; it avoids manufacturing a benefit in the absence of evidence.

## Suggested explanation format

For each step, show:

> **Signal:** observed field and baseline value. **Interpretation:** what that field supports (and what it does not). **Candidate:** technology or `manual`/`none`, with the prerequisite that makes it fit. **Constraint/control:** policy compliance, limitations, and human reviewer if required. **Scenario assumption:** explicit user-editable processing and/or waiting change, or “unchanged.” **Validation:** owner/data needed to test the hypothesis and monitor results.

This format lets an analyst distinguish dataset facts, method-based reasoning, and unverified assumptions in the same recommendation.

## Sources

- US EPA, [Lean and Clean Value Stream Mapping](https://www.epa.gov/e3/lean-and-clean-value-stream-mapping) — current-state mapping to identify non-value-added time and improvement opportunities.
- US EPA, [Lean Government Methods Guide](https://www.epa.gov/sites/default/files/2014-01/documents/lean-methods-guide.pdf) — current/future state VSM and capturing step and wait times.
- American Society for Quality, [DMAIC Process](https://asq.org/quality-resources/dmaic) — baseline measurement, root-cause analysis, solution evaluation, and controls.
- US Government Accountability Office, [GAO-26-108596, IT Systems Annual Assessment](https://www.gao.gov/assets/gao-26-108596.pdf) — description of RPA as automating routine, rules-based tasks via existing application interfaces.
- NIST, [AI Risk Management Framework 1.0](https://nvlpubs.nist.gov/nistpubs/ai/NIST.AI.100-1.pdf) — trustworthiness characteristics and context-specific appropriateness, risk, impacts, costs, and benefits.
- NIST, [AI RMF Appendix C: AI Risk Management and Human-AI Interaction](https://airc.nist.gov/airmf-resources/airmf/appendices/app-c-ai-risk-management-and-human-ai-interaction/) — human roles, oversight, context, and human-AI interaction limitations.
- NIST, [AI RMF Core](https://airc.nist.gov/airmf-resources/airmf/5-sec-core/) — documented human-AI roles/oversight, validity/reliability, and explainability-related outcomes.

The case-specific fields, constraints, scenario rules, and formulas cited above come from the supplied `Test data/README.md`, `FIELD_GUIDE.md`, `TO_BE_RULES.md`, and `CALCULATION_RULES.md`.
