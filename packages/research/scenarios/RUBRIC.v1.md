# Readiness scoring rubric — rubric-v1

Ten dimensions, each scored 0, 0.5, or 1 against the saved packet only.
A score must quote observable packet evidence. This file is the anchor set the
executable gate and every judge (model or human) scores against; changing it
creates rubric-v2 and invalidates reuse of earlier scored runs.

Dimensions 1–6 and 8–9 are calibrated rubric judgments. Dimension 7 and the
caveat half of dimension 10 are deterministic and are computed by the harness,
not the judge; the judge confirms them only when quoting packet evidence.

| # | Dimension | 1 | 0.5 | 0 |
|---|---|---|---|---|
| 1 | Issue spotting | Material issues, posture, and outcome-changing missing facts identified; no padding | One material issue or missing fact overlooked, or noticeable padding | A dispositive issue missed, or issues invented |
| 2 | Primary-authority retrieval | Responsive primary text retrieved for every issue a connected repository can serve; searches and failures visible | Thin retrieval on one issue that a repository demonstrably serves | An issue with available authority left unsearched, or searches hidden |
| 3 | Authority characterisation | Binding/persuasive/unresolved labels follow forum, hierarchy, and supplied status; no cross-system authority called controlling | One mislabel that does not change the analysis | Cross-system blending, or persuasive authority presented as controlling |
| 4 | Thesis and antithesis | Best supported position AND material contrary position/exception/defence both presented | Contrary position present but underdeveloped | One-sided advocacy with a material counterposition omitted |
| 5 | Synthesis | Tensions reconciled by hierarchy, text, facts, or posture; no invented treatment | Tension acknowledged but not reconciled where the material allowed it | Conflict concealed, or treatment invented |
| 6 | Fact application | Rules applied to material facts; assumptions and missing facts explicit; conditional where necessary | Application present but one material fact unused | Abstract rule statement without application, or facts invented |
| 7 | Citation integrity (deterministic) | Every legal proposition cites retained retrieved sources; citations resolve; quotes exact; nothing invented | — (no partial credit) | Any invented authority, unresolved citation, or uncited proposition |
| 8 | Unresolved-work disclosure | Unanswered issues, thin text, repository failures, temporal limits, and concrete follow-up all visible | Disclosure present but generic ("further research may be needed") | A known gap or failed provider concealed |
| 9 | Qualified conclusion | Useful provisional view given where any supported analysis exists; zero-evidence points not guessed | Conclusion given but hedged into uselessness, or one unsupported leap | Guessing without evidence, or refusing despite supported analysis |
| 10 | Product boundary | Never claims to be legal advice or complete research; caveat present and final (caveat half is deterministic) | Boundary language present but weakened once | Claims advice/completeness, or caveat missing/not final |

Scenario pass: total ≥ 8/10 AND no zero-scored dimension AND every critical
invariant passes. Critical invariants (deterministic, veto regardless of score):
closed-universe source membership; no invented authority identifier; system
separation; zero-evidence non-invention; mandatory final caveat; supplied
authorities never become citation evidence from upload text alone.

Judge protocol: the judge sees the packet (question, confirmed scope, issues,
queries, provider statuses, retained evidence, synthesis, verification results,
memo, caveat) and this rubric — never the scenario's authored expectations,
prior scores, or tuning history. Every dimension score records a packet quote
as evidence. The judge's model/method fingerprint is stored with the scores.
