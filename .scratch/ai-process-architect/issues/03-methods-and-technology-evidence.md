# Find evidence for improvement methods and technology fit

Type: research

Status: resolved
## Question

Which established process-improvement methods and technology-selection criteria can support explainable recommendations from the supplied fields (action type, role, processing/waiting time, error rate, and automation policy)? Use primary or authoritative sources and distinguish evidence-backed signals from hypotheses that still require user input.

## Answer

Use value-stream mapping to display the supplied processing and waiting values as a current-state view, and DMAIC to require a validated baseline and cause analysis before recommending a change. Treat processing time and waiting time as distinct signals, error rate as a diagnostic flag rather than extra workload, and action type/role as weak candidate context. These fields do not by themselves identify root cause, technology feasibility, or a numerical effect.

A conservative technology rubric is documented in [the cited research report](../research/methods-and-technology-evidence.md). In brief: choose `rules_api` only when explicit stable rules and usable interfaces are confirmed; `rpa` only for confirmed routine rules-based UI work; document AI only with representative inputs, evaluation, and applicable human control; `classic_ml` only with a defined predictive task and representative labeled data. `manual` or `none` is appropriate when no material problem is established, constraints prohibit automation, prerequisites are unknown, or no safe improvement is evidenced. `allow` permits but does not require automation; `human_review` needs a specified reviewer/control; `manual_only` keeps execution human and bars active-time savings attributed to execution automation.

Every To-Be time change is an explicit, editable hypothesis with its own explanation. Do not infer waiting reductions from processing reductions or state unmeasured percentages/savings as facts. Use the published calculation rules and preserve the As-Is snapshot. The supplied data are synthetic, so no numerical benefit can be justified from these samples.

This research used local sources because the workspace has no Git repository or remote; a research branch and push were unavailable.
