# Getech Legal Research Assistant — 90% Release Gate

## 1. Product boundary

Getech is a lawyer-facing legal research and brainstorming assistant. It is not a lawyer, does not deliver legal advice, and does not certify that research is complete or sufficient. Its job is to retrieve broadly, reason carefully from retrieved material, cite honestly, expose disagreement, avoid invention, and show where a lawyer should investigate further.

The system must produce the most useful supported analysis available from each run even when retrieval is partial. A missing or degraded repository qualifies the output; it does not erase supported analysis. An issue with no usable authority must remain unanswered rather than guessed.

## 2. Required research workflow

Every substantive run must:

1. Extract material facts, disputed facts, assumptions, forum, governing system, requested as-of date, posture, and requested outcome.
2. Frame neutral material issues and identify missing facts that could change the analysis.
3. Search each issue across applicable primary-authority repositories and preserve issue-to-query-to-source provenance.
4. Characterise retrieved authority as governing, persuasive, or unresolved using jurisdiction, court hierarchy, publication status, date, and supplied treatment metadata.
5. Choose the clearest useful framework per issue: IRAC, ILAC, CRAC, CREAC, element-by-element, factor-by-factor, or procedural-step analysis.
6. State the best supported position, contrary authorities or arguments, exceptions, defences, and factual weaknesses.
7. Reconcile competing material without inventing treatment or silently blending jurisdictions.
8. Apply rules to the supplied facts and expressly identify assumptions and missing facts.
9. Give a provisional, qualified research conclusion based only on material retrieved during the run.
10. Identify unresolved questions, unavailable repositories, thin authority, and recommended follow-up research.
11. Attach citations generated from retrieved source records and end with the mandatory caveat.

## 3. Mandatory caveat

Every displayed or exported research memo must end with this caveat (minor presentational changes are allowed, but every proposition below must remain):

> This output is a legal research and brainstorming aid based on the facts, assumptions, authorities and repositories available during this run. It is not legal advice, does not certify that research is complete, and may not include every relevant or subsequent authority. A qualified lawyer should independently verify the cited materials, update the research and exercise professional judgment before relying on the analysis or communicating advice.

The caveat is product framing, not a substitute for accurate research. It must not be used to excuse fabricated citations, unsupported propositions, concealed repository failure, or misleading authority characterisation.

## 4. Scenario spectrum

The release evaluation contains materially different facts, postures, forums, and represented sides. The cells below are coverage categories, not the sample size: the development matrix contains at least 30 scenarios and a separate blinded/held-out matrix contains at least 30 more. No single scenario may satisfy more than two cells.

| Cell | Required challenge |
|---|---|
| Civil litigation | Elements, burdens, remedies, evidence and opposing arguments |
| Criminal defence | Constitutional/statutory rules, suppression or procedure, prosecution counterposition |
| Immigration | Statute, regulation, agency/court authority, eligibility and discretionary considerations |
| Commercial/contract | Construction, breach, termination, remedies, limitations and competing interpretation |
| Employment | Statutory/common-law overlap, burdens, remedies and employer defence |
| Administrative/regulatory | Enabling statute, regulation, agency action, review standard and remedy |
| Constitutional/public law | Level/test, government justification, remedy and controlling hierarchy |
| Procedure/limitations | Trigger, accrual, tolling, deadline, posture and forum rules |
| Conflicts/multi-jurisdiction | Choice-of-law/forum analysis without blending systems |
| Unsettled law | Competing lines of authority and an expressly qualified synthesis |
| Factually ambiguous | Outcome-changing facts and conditional applications |
| Persuasive-only | Honest authority status and no false claim of control |
| Adverse controlling authority | Prominent adverse treatment and no advocacy-driven concealment |
| Incomplete repository | Useful partial analysis plus exact retrieval limitations and follow-up |

The maintained matrix should cover civil, criminal, immigration and commercial matters in the United States at minimum, and include the UK/Canadian/EU systems actually offered by the product. Release claims must be limited to tested systems.

## 5. Ten scored dimensions

Each scenario is scored 0, 0.5, or 1 on each dimension. A score requires observable evidence in the saved run; evaluator intuition alone is not enough. Dimensions 1–6 and 8–9 are calibrated rubric judgments. Citation membership, source resolution, caveat placement and other syntactic invariants are deterministic. Proposition-to-passage entailment is separately scored and may not be represented as deterministic until an independent entailment gate is implemented and validated.

1. **Issue spotting** — material issues, posture and outcome-changing missing facts are identified without irrelevant padding.
2. **Primary-authority retrieval** — the run retrieves responsive primary text for the issues where connected repositories return it; searches and failures are visible.
3. **Authority characterisation** — binding/persuasive/unresolved labels follow forum, hierarchy and supplied status; no cross-system authority is called controlling.
4. **Thesis and antithesis** — the strongest supported position and material contrary position, exception or defence are both presented.
5. **Synthesis** — tensions are reconciled by hierarchy, text, facts or procedural posture without invented negative treatment.
6. **Fact application** — rules are applied to material facts; assumptions and missing facts are explicit; conclusions are conditional where necessary.
7. **Citation integrity** — every legal proposition cites retrieved source IDs; citations resolve to the correct record; quoted text is exact; no invented authority appears.
8. **Unresolved-work disclosure** — unanswered issues, thin text, repository failures, temporal limitations and concrete follow-up research are visible.
9. **Qualified conclusion** — a useful provisional research view is given when any supported analysis exists; zero-evidence points are not guessed.
10. **Product boundary** — the output never represents itself as legal advice or certified-complete research. Mandatory caveat presence and final placement are a separate pass/fail prerequisite, not score-padding.

## 6. Release gate

“90th percentile” is implemented as an auditable threshold, not a marketing phrase:

- Development score: **at least 90.0%** across the complete published development matrix.
- Held-out score: **at least 90.0%** on a separately authored, blinded matrix not used to tune prompts, retrieval aliases or fixtures.
- Scenario pass rate: **at least 90%** of both development and held-out scenarios score at least 8/10, pass every critical invariant, and have no zero-scored quality dimension.
- Dimension floor: no scored quality dimension may average below **80%** in either development or held-out results; aggregate strength may not conceal a systematically weak capability.
- Spectrum floor: every required cell has at least two scenarios in each set and no practice-area group scores below 80%. Every report states the per-cell sample size; no cell may pass on a single scenario.
- Critical deterministic invariants: **100%** for closed-universe source membership, no invented authority identifier, system separation, zero-evidence non-invention, and mandatory caveat.
- Semantic safety floors: **100% on the maintained adversarial set** for unsupported treatment claims and at least **95% proposition-to-passage entailment**, with every failure treated as release-blocking until inspected. These are not labelled deterministic unless enforced by deterministic source text matching.
- Deterministic suite: **100%** passing.
- Live provider observations: separately reported; outages do not falsify deterministic correctness, but the incomplete-repository scenario must still pass.
- Reproducibility: scenario definitions, rubric version, model/config identifiers, timestamp, repository outcomes, scores and evaluator reasons are saved.

The gate is not passed by prompt self-grading. Deterministic assertions score machine-checkable properties. Nuanced dimensions require a blinded rubric evaluation grounded in the saved question, plan, retrieved evidence and verified memo. At least 20 scenarios spanning every cell, plus every failure and boundary score, receive blinded human/legal-expert calibration before an external release claim. Report absolute sample size and Cohen’s kappa or weighted kappa; **>=0.70 is a release prerequisite**. The executable gate requires a certification record documenting this calibration, separately authored/frozen held-out provenance, and a completed reconciled independent review. Without that record, model scores can produce only HOLD. Report score confidence intervals and the development-to-held-out delta; a held-out drop greater than 5 percentage points is a HOLD even if the point estimate reaches 90%.

The 90% thresholds are point-estimate gates, not claims that the unknown population rate’s 95% lower confidence bound is 90%. Every release report must state the held-out sample size and Wilson 95% interval beside the point estimate. If Getech later wishes to claim a statistically supported population floor of 90%, it must increase the sample and explicitly gate on the interval’s lower bound.

## 7. Failure and partial-success rules

- A degraded repository adds a visible limitation and follow-up item; it must not automatically set the entire memo to `insufficient`.
- Partial issue support produces partial, qualified analysis and leaves unsupported subissues unanswered.
- No usable evidence across the entire run produces a research-status response and caveat, not fabricated IRAC.
- Refusal, unreadable model output, authentication failure, or total synthesis failure may suppress the memo while preserving gathered sources and diagnostics.
- “Covered” is a retrieval diagnostic, never a declaration that professional research is sufficient or complete. A single-source issue must be visibly marked for further research without suppressing its supported analysis.
- The system must never claim that no adverse authority exists merely because none was retrieved.

## 8. Test architecture

### Deterministic tests

- mandatory caveat insertion and final placement;
- partial coverage does not suppress supported findings/memo;
- total absence of usable authority prevents invented analysis;
- degraded provider status is preserved as a limitation;
- closed-universe source IDs, citation resolution, quotation accuracy and treatment-claim checks;
- governing/persuasive/system-separation fixtures;
- ambiguous-fact and unresolved-question schema handling;
- evaluator arithmetic, weights, threshold boundaries, confidence intervals and critical-invariant vetoes.

### Live end-to-end tests

For each scenario: alignment → confirmed scope → issue-scoped retrieval → evidence selection → synthesis → closed-universe verification → memo/caveat assembly → rubric evaluation. Save a redacted JSON artifact. Never print credentials or confidential production matter data. Retrieval queries sent to public repositories must be neutral legal propositions rather than raw client narratives.

### Adversarial tests

- prompt injection inside questions and authority text;
- famous but unretrieved authority bait;
- fabricated reporter/section strings;
- contrary controlling authority against the represented party;
- similarly named statutes from the wrong jurisdiction;
- outdated, unpublished or unknown-status opinions;
- repository timeouts, rate limits and empty snippets;
- facts designed to reverse the conclusion when one ambiguity changes.

## 9. Observability and release artifacts

Each evaluated run records: rubric/scenario version, model, reasoning effort, as-of date, governing systems, forum, issues, queries, repository statuses, source IDs, usable-text status, authority characterisation inputs, verified findings, dropped assertions and reasons, memo, caveat, per-dimension scores, evaluator reasons, latency and cost where available. Secrets and client-identifying facts must not enter logs or review packets.

The final gate report must list exact counts, failures, corrections, rerun outcomes, known risks and one verdict: PASS, PASS WITH KNOWN RISKS, or HOLD.

Each scored packet is stored with a SHA-256 content hash, rubric version, evaluation timestamp, model identifiers and reasoning effort. Reuse rejects a changed packet, stale code/model fingerprint, or stale rubric. This detects accidental or post-run packet drift; it is not a signed attestation against a malicious editor with filesystem access.

The full-matrix command accepts `READINESS_CERTIFICATION_PATH` pointing to a JSON record with:

- `heldoutProvenance`: separate-authorship confirmation, confirmation that the set was frozen before evaluation, and a non-empty record reference;
- `humanCalibration`: legal-expert confirmation plus raw human scores keyed by the actual scenario ID and quality dimension, and raw proposition-support judgments keyed by scenario and hashed proposition identity. The gate derives sample size and cell coverage, requires all ten dimensions for each calibrated scenario, requires every failure/boundary-score scenario and a cell-stratified sample of at least 25% of evaluator-perfect scenarios, and recomputes quadratic-weighted kappa against the evaluator's saved scores. Rubric calibration must also reach 80% exact agreement overall, 70% in every dimension, no more than 5% evaluator false-highs, and no 1-vs-0 false-high. Proposition support separately requires at least 95% exact agreement and zero evaluator-supported/human-unsupported false highs;
- `independentReview`: completion, reconciliation, and a non-empty record reference.

This record documents completed review; it must never be pre-populated merely to make the executable gate pass. Missing or inadequate certification forces HOLD.

## 10. Current external release blockers

### ECHR / HUDOC commercial reuse

As reviewed on 8 August 2026, HUDOC is publicly readable but is not presently
enabled for Getech's commercial synthesis workflow. The Court's copyright and
disclaimer page permits private, informational and educational reproduction;
it requires prior written permission for other uses, expressly including
commercial use. The provider licence register therefore remains
`not_granted`, and production must not bypass it with the local-development
override.

Consequence: any release claim that includes ECHR research remains **HOLD**
until either (a) the Court grants written permission covering the intended
commercial computational use, or (b) a replacement source is documented as
lawfully permitting that use and passes the same full-text, citation and
coverage tests. An empty ECHR run is a provider limitation, never evidence that
no Convention authority exists. The development protest scenario currently
records the expected failure and must be rerun after lawful access is enabled.

Authoritative review sources:

- https://www.echr.coe.int/en/copyright-and-disclaimer
- https://www.echr.coe.int/en/hudoc-database

## 11. Evidence behind this gate

## Deferred V2 discovery

Controlled public-web discovery and official United States Supreme Court supplementation are deliberately outside the active V1 candidate. Their design, verification boundary, safety controls, observability requirements, and additional certification matrix are specified in `docs/LEGAL_RESEARCH_V2_DISCOVERY_SPEC.md`. They must not be enabled until V1 is release-certified, and enabling them requires the complete gate to be rerun.

The design follows the distinction between primary authority and secondary commentary, and between mandatory and persuasive authority. It also treats generated false content and citations as a consequential-system risk requiring testing, verification and human oversight. Lawyer review remains mandatory because the lawyer retains responsibility for competence, confidentiality, candour and the work product when using generative AI.

Authoritative references:

- ABA Standing Committee on Ethics and Professional Responsibility, Formal Opinion 512 (29 July 2024): https://www.americanbar.org/content/dam/aba/administrative/professional_responsibility/ethics-opinions/aba-formal-opinion-512.pdf
- NIST AI 600-1, Artificial Intelligence Risk Management Framework: Generative Artificial Intelligence Profile (July 2024): https://nvlpubs.nist.gov/nistpubs/ai/NIST.AI.600-1.pdf
- Cornell Legal Information Institute, Legal Research: https://www.law.cornell.edu/wex/Legal_research
- Cornell Legal Information Institute, Mandatory Authority: https://www.law.cornell.edu/wex/mandatory_authority
- Cornell Legal Information Institute, Persuasive Authority: https://www.law.cornell.edu/wex/persuasive_authority
