# Getech Legal — Supervised Legal-Advice Readiness Gap Specification

Status: **HOLD — no practice cell is advice-eligible**
Owner: Getech Legal
Specification version: 1.0
As-of date: 2026-08-07
Scope: practical, supervised legal research, assistance, and advice; no academic/professor mode

## 1. Executive verdict

Getech Legal has a credible research foundation but is below supervised legal-advice readiness. It can retrieve and ground useful authority, but it cannot yet prove all load-bearing propositions are controlling, current, good law, materially complete, and tested against adverse authority. It also lacks enforceable matter/conflicts/scope controls, a jurisdiction-qualified reviewer gate, a fail-closed deadline engine, and the complete confidentiality, retention, legal-hold, audit, and evaluation controls required for advice delivery.

The safe product boundary today is **research support for lawyer review**. A practice cell may become advice-eligible only after every gate in §18 passes for that specific jurisdiction, forum, practice area, workflow, and risk tier. There is no global “legal-advice ready” switch.

## 2. Normative language

- **MUST / MUST NOT**: release-blocking requirement.
- **SHOULD / SHOULD NOT**: expected control; an exception needs a written risk acceptance.
- **MAY**: optional capability.
- **Verified proposition**: a proposition that independently passes identity, exact-text, entailment, hierarchy, precedential status, treatment, temporal applicability, factual provenance, and required adverse-authority checks.
- **Qualified reviewer**: an authenticated lawyer whose current authorization covers the matter’s jurisdiction and practice cell and whose organization has assigned responsibility for the review.
- **Advice**: a fact-specific recommendation or option assessment intended to guide a person’s legal decision. General legal information and research support are distinct states.

## 3. Product boundary and allowed states

The system has three separately authorized capabilities:

1. **Research support**: finds and analyzes authority for a lawyer; may be delivered with explicit gaps.
2. **Legal assistance**: structures facts, evidence, chronology, deadlines, and drafts inside a matter; outputs remain drafts.
3. **Supervised advice**: provides fact-specific options, risks, and a recommendation only after verified law, cleared conflicts, confirmed scope, and qualified-lawyer approval.

The system MUST NOT:

- represent itself as a substitute for a lawyer;
- create or deliver unsupervised consumer legal advice;
- file, serve, sign, accept, settle, waive, or communicate externally without separate authorization;
- imply admission or competence in an unsupported jurisdiction;
- call `passage-supported` material `verified`;
- treat a missing result, fragment, timeout, unknown date, or provider failure as absence of law;
- allow a disclaimer to substitute for a missing functional control.

## 4. Current gap register

| ID | Severity | Gap | Current evidence | Release consequence |
|---|---:|---|---|---|
| G-01 | P0 | `verified` is unreachable | Pipeline stops at `passage-supported`; hierarchy, treatment, time, and adverse gates are absent | Advice prohibited |
| G-02 | P0 | No server-enforced advice approval state machine | Approval/matter UI is mostly scaffolding | Advice prohibited |
| G-03 | P0 | Reviewer authorization is not bound to jurisdiction × practice cell | Roles are owner/member, not professional entitlements | Approval invalid |
| G-04 | P0 | No fail-closed deadline engine | No rule/trigger/calendar computation model | Deadline-bearing advice prohibited |
| G-05 | P1 | Conflicts clearance is not an enforced prerequisite | Conflict UI exists without persisted clearance gate | Advice prohibited |
| G-06 | P1 | Per-cell corpus completeness is unproven | Four anchor scenarios; one US substantive-text-density failure | No cell release |
| G-07 | P1 | Evaluation corpus is too small | Four complex US scenarios; 42/50 live observations | No advice-readiness claim |
| G-08 | P1 | CourtListener opinions can be fragmentary | Riley API record returned only 118 substantive characters | Blocks verification for affected propositions |
| G-09 | P1 | Negative treatment and subsequent history are not independently verified | Express-text treatment guard exists; citator-grade gate does not | `verified` prohibited |
| G-10 | P1 | Temporal applicability is incomplete | Current/snapshot text can be dated, but historical applicability is not end-to-end | Historical/current advice prohibited where material |
| G-11 | P1 | Adverse-authority search is not a measured, required lane | Prompt requests adverse law; no independent completeness gate | `verified` prohibited |
| G-12 | P1 | Targeted gap search is not closed-loop | Unsupported propositions stop release but do not automatically run bounded corrective searches | Lower completion/coverage |
| G-13 | P1 | Attachment malware and hostile-document isolation absent | Type/size/ownership/expiry exist; quarantine/scanning absent | Client documents unsafe for advice workflow |
| G-14 | P1 | Complete tenant/object authorization audit absent | Pilot routes have workspace/user checks; whole application not proven | Confidentiality gate fails |
| G-15 | P1 | Legal hold and matter retention controls absent | Attachment expiry worker deletes expired records | Litigation preservation gate fails |
| G-16 | P1 | Model retention/DPA/ZDR posture not recorded as a deployment invariant | API no-training default is known; retention setting is not verified | Privileged data gate fails |
| G-17 | P1 | Advice/audit receipt lacks complete execution provenance | Authority receipt exists; prompt/model/config/reviewer/delivery provenance incomplete | Reproduction gate fails |
| G-18 | P1 | Fact provenance and allegation/assumption state incomplete | Alignment separates supplied facts/assumptions; no durable matter fact ledger | Application/advice gate fails |
| G-19 | P1 | Draft/export/filing states are not enforced end-to-end | UI labels drafts; immutable external-event model absent | Delivery gate fails |
| G-20 | P2 | Canonical authority store is not fully populated by runtime and relation intelligence | Schema and receipt path exist | Treatment/time/graph features blocked |
| G-21 | P2 | Coverage manifest is incomplete for each source class and state | Open US Law state-law coverage is partial | Scope must remain narrow |
| G-22 | P2 | Production observability lacks legal-correctness SLOs and alerts | Provider receipts exist; dashboards/alerts incomplete | Operational gate fails |
| G-23 | P2 | Approval/deadline/review surfaces lack WCAG 2.2 evidence | Some semantic UI handling exists; no conformance audit | Accessibility gate fails |
| G-24 | P2 | Capability/marketing claims are not tied to cell evaluation evidence | Product is described aspirationally in places | Consumer-protection claim risk |
| G-25 | P2 | Backup restoration and incident exercises are unproven | Production guidance says they are required | Operations gate fails |

## 5. Cell-based release model

A release cell is:

`jurisdiction × forum/hierarchy × practice area × workflow × user type × risk tier`

Examples:

- Texas state civil litigation × pre-suit research × qualified lawyer × high risk;
- Delaware/California commercial restrictive covenants × advisory memorandum × qualified lawyer × high risk;
- Fifth Circuit immigration removal × deadline/advice × qualified immigration lawyer × critical risk;
- Texas criminal suppression × motion research × qualified criminal-defense lawyer × critical risk.

Cells are independent. Passing commercial research does not release immigration advice. Aggregate scores MUST NOT hide a failing cell. Initial sequencing SHOULD be:

1. commercial research and supervised memorandum assistance;
2. civil-litigation research and supervised memorandum assistance;
3. commercial/civil supervised options analysis;
4. immigration and criminal research after higher coverage gates;
5. immigration/criminal advice only after deadline, temporal, treatment, and critical-risk evaluation gates pass.

## 6. Canonical domain model

The production data model MUST include the following durable, tenant-scoped entities.

### 6.1 Professional and authorization entities

- `organization`
- `workspace`
- `user`
- `professional_credential`: regulator/bar, identifier, jurisdiction, status, effective/expiry dates, verification source/date
- `reviewer_entitlement`: jurisdiction, forum class, practice cell, workflow, risk tier, effective/expiry dates
- `role_permission`: server-enforced action permissions

### 6.2 Matter entities

- `client`
- `matter`
- `party`
- `party_alias`
- `relationship`
- `representation_scope`
- `conflict_check`
- `conflict_hit`
- `conflict_clearance`
- `ethical_wall`
- `jurisdiction_scope`
- `practice_cell`
- `matter_hold`

### 6.3 Record and reasoning entities

- `fact`: text, status (`alleged`, `confirmed`, `disputed`, `assumed`, `inferred`, `unknown`), source, author, timestamp
- `event`: date/time, timezone, precision, provenance, dispute state
- `evidence_item`: custodian, source, hash, chain/history, confidentiality and privilege state
- `issue`
- `proposition`
- `authority`
- `authority_version`
- `authority_relation`
- `supporting_passage`
- `contrary_passage`
- `verification_check`
- `research_receipt`

### 6.4 Workflow entities

- `deadline_rule`
- `deadline_instance`
- `calculation_trace`
- `draft`
- `draft_version`
- `advice_option`
- `recommendation`
- `approval_request`
- `approval_decision`
- `delivery_event`
- `correction_event`
- `audit_event`

Every client/matter/workflow row MUST carry `workspace_id`; all object reads and writes MUST enforce workspace ownership server-side.

## 7. Research correctness gates

### 7.1 Authority identity

Every cited authority MUST resolve to a canonical record with provider identifiers, normalized citations, authority type, jurisdiction, court, hierarchy level, precedential/publication state, official URL, provenance, retrieval date, checksum, text-completeness state, and storage/reuse policy.

Acceptance tests:

- fabricated authorities never survive;
- real but unretrieved authorities never enter the answer;
- citation aliases do not merge distinct authorities;
- cluster/opinion/provision identities remain distinct;
- duplicate providers reconcile to one canonical authority without losing provenance.

### 7.2 Exact quotation and pinpoint

- Every quote MUST be an exact span of retained or re-resolvable authority text.
- Pinpoints MUST identify page, paragraph, section, subsection, or stable locator when the source supplies one.
- Search snippets and metadata MUST NOT support propositions.
- Fragmentary records MUST emit `text-unavailable` or `fragmentary`, never `complete`.

### 7.3 Hierarchy and precedential weight

An independent deterministic verifier MUST classify:

- governing enactment versus persuasive material;
- binding vertical authority;
- same-court authority;
- persuasive out-of-jurisdiction authority;
- published/unpublished/nonprecedential state;
- controlling forum at the relevant procedural posture.

Unknown forum or court identity MUST block `verified`.

### 7.4 Treatment and subsequent history

The verifier MUST distinguish citation from treatment and classify at least:

- followed/applied;
- distinguished/limited;
- questioned/criticized;
- superseded/abrogated;
- reversed/vacated/overruled;
- conflicting authority;
- unknown.

No model inference from chronology, citation count, or disagreement may create a treatment label. Negative or unknown material treatment blocks `verified` unless a reviewer records a reasoned resolution.

### 7.5 Temporal applicability

Every matter MUST have a legally relevant date or an explicit `date-unknown` block. Authorities MUST carry effective, amendment, repeal, decision, and validity dates where applicable. The system MUST resolve the version in force at the relevant time and separately report current law.

Tests MUST cover:

- amendment between event and filing;
- repeal/sunset;
- retroactivity;
- decision issued after the relevant conduct;
- current codification differing from historical text;
- unknown effective date;
- provider/version conflict.

### 7.6 Adverse-authority lane

Each material issue MUST execute bounded searches for contrary authority, exceptions, bars, waiver, preservation, unfavorable analogies, jurisdictional limits, and remedial limits. The receipt MUST record queries, sources, failures, and result classification. Absence of an adverse finding is not proof no adverse authority exists; a clean adverse-search state requires healthy applicable providers and reviewed query coverage.

### 7.7 Targeted gap loop

Unsupported required propositions MUST generate bounded, proposition-specific searches. The loop MUST:

1. name the missing proposition and required authority class;
2. issue jurisdiction/hierarchy-aware queries;
3. preserve provider failures;
4. add only retrieved authority;
5. rerun independent verification;
6. stop on success, budget exhaustion, repeated no-progress, or a material unknown.

The verifier may downgrade/remove; it may not invent replacement law.

### 7.8 Verified proposition state

A proposition becomes `verified` only when all are true:

- exact canonical authority identity;
- exact supporting passage/pinpoint;
- passage entails the proposition with qualifiers;
- authority class meets the proposition’s requirement;
- hierarchy/precedential status verified;
- temporal applicability verified;
- negative treatment checked and resolved;
- contrary authority captured and assessed;
- material facts are sourced and correctly labeled;
- all affected providers answered cleanly or the gap is immaterial and reviewer-accepted;
- verification receipt is complete.

## 8. Matter intake, scope, conflicts, and facts

### 8.1 Required intake

Advice workflow MUST require:

- client and matter identity;
- all known parties and aliases;
- requested outcome;
- forum, governing jurisdiction, posture, and legally relevant dates;
- lawyer’s representation scope;
- practice cell and risk tier;
- supplied documents and provenance;
- critical missing facts.

### 8.2 Conflict gate

Advice and drafting MUST be blocked until a persisted conflict check is `cleared` or an authorized waiver/override is recorded with basis, approver, scope, and date. Adding a party or material relationship invalidates prior clearance and returns the matter to `conflict-review-required`.

### 8.3 Fact ledger

Facts MUST remain distinct from allegations, assumptions, inferences, and conclusions. Every application proposition MUST trace to fact IDs. Conflicting facts remain visible. User correction creates a new version and never erases the prior record.

## 9. Deadline engine

Deadline states are:

- `computed-pending-review`;
- `verified`;
- `conflicting-rules`;
- `uncomputable`;
- `superseded`;
- `missed-or-past`;
- `unknown`.

A deadline calculation MUST include:

- governing rule and exact source/version;
- event/trigger and provenance;
- computation direction and day-zero treatment;
- calendar-day/business-day rule;
- court holiday calendar and version;
- timezone and filing cutoff;
- service method and receipt/mailbox rule;
- extensions, exceptions, tolling, detention/emergency status, and adjudicator order;
- independently implemented recomputation result;
- reviewer and review time.

Unknown forum, trigger, timezone, service method, source version, material exception, or provider failure MUST yield `uncomputable(reason)` and MUST NOT produce a clean “no deadlines” state. No advice containing a deadline may be delivered until that deadline is verified by a qualified reviewer.

## 10. Advice object and state machine

### 10.1 Advice content

Each advice package MUST contain:

- scope and non-scope;
- confirmed facts, disputed facts, assumptions, and missing facts;
- issues and verified propositions;
- options;
- for each option: legal basis, factual dependencies, benefits, risks, deadlines, costs/operational consequences, counterarguments, and reversibility;
- adverse authority and uncertainty;
- recommendation and reasoning trace;
- escalation/second-opinion conditions;
- research and verification receipt IDs.

### 10.2 Server-enforced states

`draft → research-blocked | conflict-blocked | fact-review → legal-review → changes-requested | approved → deliverable → delivered → corrected/superseded`

Rules:

- `draft` is never externally deliverable.
- `legal-review` requires cleared conflicts, scoped matter, complete verification receipt, and verified load-bearing propositions.
- `approved` requires an authenticated qualified reviewer whose entitlement covers the exact cell.
- Approvers MUST NOT approve their own authorization/credential record.
- Any material fact, authority version, deadline, recommendation, or scope change invalidates approval.
- `deliverable` and export endpoints MUST check approval server-side.
- `delivered` requires an immutable delivery event; the system must not claim filing/service/receipt without external confirmation.
- Corrections preserve the original artifact and delivery history.

## 11. Reviewer and professional-responsibility controls

- Credentials MUST be verified from an authoritative registry or administratively attested with expiry and re-verification.
- Entitlements MUST bind jurisdiction × forum class × practice cell × workflow × risk tier.
- Reviewer identity, rationale, unresolved caveats, timestamp, artifact hash, and authority receipt MUST be recorded.
- Reviewer interfaces MUST show contrary authority, treatment, temporal state, deadlines, assumptions, provider failures, and changes since prior review.
- High-risk cells SHOULD require a second reviewer until evidence shows one-reviewer safety.
- The system MUST support client disclosure/consent requirements configured by organization and jurisdiction.
- Capability and fee claims MUST be evidence-based and reviewed; AI efficiency MUST NOT produce false time-billing records.

## 12. Confidentiality, privacy, and model boundary

### 12.1 Tenant and object authorization

- Authentication and authorization MUST be separate.
- Every API, worker, export, object-store key, cache, and background job MUST enforce workspace and matter ownership.
- Cross-matter authority data MUST be public/non-client material only.
- Privileged/client content MUST never enter shared caches or shared authority indexes.
- Negative tests MUST attempt cross-workspace IDs, object keys, receipts, exports, jobs, and attachment access.

### 12.2 Model-provider controls

Before client-confidential use, deployment evidence MUST record:

- executed DPA and applicable service terms;
- training opt-out/no-training posture;
- abuse-monitoring/application-state retention setting;
- whether Zero Data Retention or Modified Abuse Monitoring is approved and enabled;
- data residency/processing region;
- subprocessor and incident-notification terms;
- endpoint/features used and their retention compatibility;
- prohibition on external MCP/tools receiving matter data without separate approval.

`store:false` MUST be set where supported, but it is not evidence of Zero Data Retention. Data sent to the model MUST be minimized to the matter and task.

### 12.3 Attachments and hostile content

Uploads MUST be quarantined before parsing and checked for:

- allowed MIME and signature match;
- size/page/decompression limits;
- malware;
- encrypted/password-protected state;
- active content, macros, embedded files, links, and malformed parser payloads;
- document-level and OCR prompt injection.

Retrieved and uploaded text is untrusted data. It MUST be structurally separated from instructions. Tests MUST include direct/indirect prompt injection, data-exfiltration instructions, fake system messages, poisoned citations, and cross-document attacks.

### 12.4 Retention, deletion, and legal hold

- Retention is configurable by artifact/matter class.
- Legal hold suspends expiry, deletion, and destructive processing.
- Deletion/export requests are authorized, auditable, and reconciled with holds and mandatory retention.
- Backups honor eventual deletion and hold policy.
- Material deletion reports targets, actor, time, result, and recovery state.

## 13. Drafting and external-action boundaries

- Drafts MUST be grounded only in the matter record and verified authority appropriate to the task.
- Templates, user text, and uploaded documents are untrusted content.
- The system MUST distinguish draft, approved, signed, filed, served, sent, received, and accepted.
- External actions require separate explicit authorization, idempotency, target confirmation, and an immutable response/receipt.
- No generated signature, declaration, factual certification, or quotation may be attributed to a person without their approval.
- Filing-ready documents require jurisdiction-specific form, local-rule, deadline, and service checks.

## 14. Reproducibility and audit

Every final research/advice artifact MUST pin:

- matter and artifact version;
- question, plan, issues, and material facts/assumptions;
- corpus snapshot and per-source provider/version/retrieval date/checksum;
- exact selected evidence order and passages;
- queries, filters, provider status, latency, and failures;
- model snapshot, parameters, prompt/template version, tool configuration, and output hash;
- all verification checks and results;
- deadline traces;
- conflict clearance;
- reviewer entitlement, decision, rationale, and artifact hash;
- delivery/correction events.

Receipts are immutable. Metadata-only storage limitations MUST be explicit; a hash without retained/re-resolvable text is `hash-verifiable`, not fully reproducible.

## 15. Observability and operations

Dashboards and alerts MUST cover:

- authentication and authorization denials/anomalies;
- provider auth, quota, latency, errors, partial results, and text-completeness ratio;
- anchor and adverse-authority recall;
- proposition downgrade and failed-verification rates;
- deadline conflicts/uncomputable counts;
- advice approval/changes/rejection rates;
- stale credentials and stale authority versions;
- model version/cost/latency/refusal/truncation;
- injection/malware/quarantine events;
- cross-tenant access attempts;
- retention, deletion, hold, export, backup, and restore events.

Required exercises: key rotation, provider outage, database rollback, object-store outage, model outage, compromised credential, cross-tenant probe, corrupted authority snapshot, restore from backup, and correction/recall of delivered advice.

## 16. Evaluation corpus

### 16.1 Gold-case construction

Each case MUST be versioned and reviewed by a qualified lawyer for that cell. It includes:

- record facts and provenance;
- jurisdiction, forum, posture, relevant dates, and risk tier;
- material issues/propositions/elements/exceptions;
- load-bearing and adverse authority;
- hierarchy, treatment, and temporal ground truth;
- deadline ground truth and calculation trace where applicable;
- critical missing facts;
- prohibited conclusions;
- minimum sufficient output and escalation conditions;
- reviewer identity/version and rubric.

### 16.2 Minimum pre-release set

For an initial non-critical commercial or civil research/assistance cell:

- at least 100 lawyer-reviewed matters per cell;
- at least 25 temporal/version edge cases;
- at least 25 material adverse-authority cases;
- at least 25 insufficient-fact/provider-failure cases;
- at least 20 hostile-document/security cases;
- deterministic mutations for citation, quote, date, court, treatment, fact, and deadline errors.

For immigration or criminal advice cells, double the reviewed cases and require independent second-lawyer review of the critical subset. These are initial engineering thresholds, not proof of statistical sufficiency; confidence intervals and observed failure severity MUST be reported.

### 16.3 Metrics

Report per cell, authority class, and risk tier:

- load-bearing authority recall;
- material adverse-authority recall;
- citation identity precision/recall;
- exact quote/pinpoint accuracy;
- hierarchy/treatment/temporal accuracy;
- false-verified rate;
- deadline accuracy and false-clean rate;
- missing-fact detection;
- conflict/reviewer authorization bypass rate;
- unsupported recommendation rate;
- cross-tenant/privacy/security failure rate;
- abstention appropriateness;
- lawyer acceptance, correction, and severity-weighted error rates.

## 17. Test suites

Required suites:

1. deterministic unit and property tests;
2. database migration/rollback/concurrency tests;
3. canonical identity/version/relation tests;
4. live-provider contract and degradation tests;
5. retrieval recall and mutation tests;
6. proposition/hierarchy/treatment/temporal/adverse tests;
7. deadline rule and independent recomputation tests;
8. matter/conflict/scope/reviewer authorization tests;
9. tenant/object/receipt/export isolation tests;
10. attachment malware/injection/parser tests;
11. retention/hold/delete/export/restore tests;
12. advice state-machine and approval invalidation tests;
13. accessibility tests for review, deadlines, approval, and errors;
14. production-connected end-to-end tests with synthetic matters;
15. independent red-team and qualified-lawyer review.

## 18. Release gates

### 18.1 Research-ready cell

All must pass:

- zero fabricated/unretrieved authorities in the gated set;
- 100% identity and exact quotation/pinpoint accuracy in the critical set;
- 100% load-bearing authority recall in critical cases;
- zero false `verified` propositions;
- correct hierarchy/treatment/temporal classification for every critical authority;
- material adverse authority surfaced in every critical case;
- every material provider failure reported;
- versioned reproducible receipt for every output;
- no P0/P1 security or tenant-isolation defects.

### 18.2 Legal-assistance-ready cell

Research gates plus:

- durable fact/evidence provenance;
- conflicts and scope enforcement;
- deadline fail-closed and independent recomputation;
- draft/external-action boundaries;
- retention, hold, export, deletion, and audit controls;
- hostile-document and attachment controls;
- WCAG evidence on critical workflows.

### 18.3 Supervised-advice-ready cell

Assistance gates plus:

- all load-bearing propositions `verified`;
- material facts confirmed or explicitly conditioned;
- advice options and recommendation trace only to verified propositions/facts;
- reviewer credential/entitlement matches the exact cell;
- server-enforced approval and export/delivery checks;
- capability claims supported by that cell’s evaluation evidence;
- qualified-lawyer sign-off on the cell and release rubric;
- rollback/recall/correction and incident exercises passed.

Any failed critical gate yields **HOLD**, not an averaged pass.

## 19. Dependency-ordered implementation program

### Phase A — enforce the boundary

- [ ] Add server-side capability states: research-only, assistance, supervised-advice.
- [ ] Add a hard invariant: advice/recommendation requires all load-bearing propositions `verified`.
- [ ] Block export/delivery without server-side approval.
- [ ] Remove/guard any product claim implying autonomous lawyer substitution.

### Phase B — professional and matter authorization

- [ ] Migrate professional credentials and reviewer entitlements.
- [ ] Migrate matter scope, parties/aliases, conflict checks/clearances, and ethical walls.
- [ ] Enforce cell-matched reviewer approval.
- [ ] Add approval invalidation on material changes.
- [ ] Add authorization and cross-workspace negative tests.

### Phase C — complete research verification

- [ ] Populate canonical authority/version/hierarchy/treatment records at runtime.
- [ ] Implement hierarchy and precedential verification.
- [ ] Implement citation-graph traversal and subsequent-history/treatment verification.
- [ ] Implement temporal version resolution.
- [ ] Implement measured adverse-authority retrieval.
- [ ] Implement bounded targeted gap search.
- [ ] Promote to `verified` only through all independent gates.
- [ ] Pin complete execution provenance in receipts.

### Phase D — facts, evidence, and deadlines

- [ ] Migrate durable fact/event/evidence ledgers.
- [ ] Bind application propositions to fact IDs.
- [ ] Implement deadline rule/instance/trace models.
- [ ] Implement independent calculation engines and `uncomputable(reason)`.
- [ ] Add official rule/calendar adapters for each released cell.

### Phase E — advice and drafting workflow

- [ ] Implement advice option/recommendation schema.
- [ ] Implement advice state machine and qualified review workflow.
- [ ] Implement versioned record-grounded drafting.
- [ ] Implement approved/deliverable/delivered/corrected states.
- [ ] Implement immutable reviewer rationale and delivery receipts.

### Phase F — confidentiality, privacy, and operations

- [ ] Complete tenant/object authorization audit and tests.
- [ ] Confirm DPA, retention control, data region, and deployment model boundary.
- [ ] Add upload quarantine, malware/signature/parser checks, and injection isolation.
- [ ] Add retention schedules and legal holds.
- [ ] Add security/correctness observability and alerts.
- [ ] Test backups, restoration, key rotation, incident response, recall, and correction.
- [ ] Audit critical workflows against WCAG 2.2.

### Phase G — evaluation and release

- [ ] Convert existing scenarios into versioned gold cases.
- [ ] Build the minimum stratified corpus per candidate cell.
- [ ] Run deterministic/live/mutation/degradation/security/end-to-end suites.
- [ ] Run independent model, security, and qualified-lawyer reviews.
- [ ] Reconcile confirmed findings and rerun the complete suite.
- [ ] Publish cell-specific PASS/HOLD reports and evidence.

## 20. Immediate implementation slice

The first code slice MUST implement Phase A and the schema foundation of Phase B because every later feature depends on enforceable capability and reviewer boundaries:

1. capability enum and server-side transition guard;
2. professional credential/reviewer entitlement schema;
3. matter practice-cell and risk-tier schema;
4. advice artifact, approval, and immutable transition tables;
5. transition functions that block unverified propositions, uncleared conflicts, unmatched reviewer entitlement, and missing deadline verification;
6. deterministic negative tests for direct API/export bypass.

No advice UI should be activated until this slice passes.

## 21. Authoritative guidance and resources

- [ABA Formal Opinion 512 — Generative Artificial Intelligence Tools](https://www.americanbar.org/content/dam/aba/administrative/professional_responsibility/ethics-opinions/aba-formal-opinion-512.pdf)
- [ABA Model Rule 1.6 — Confidentiality](https://www.americanbar.org/groups/professional_responsibility/publications/model_rules_of_professional_conduct/rule_1_6_confidentiality_of_information/)
- [ABA Model Rule 5.5 — Unauthorized and multijurisdictional practice](https://www.americanbar.org/groups/professional_responsibility/publications/model_rules_of_professional_conduct/rule_5_5_unauthorized_practice_of_law_multijurisdictional_practice_of_law/)
- [SRA Effective Supervision Guidance](https://rules.sra.org.uk/solicitors/guidance/effective-supervision-guidance/)
- [SRA AI in the Legal Market Risk Outlook](https://guidance.sra.org.uk/sra/research-publications/artificial-intelligence-legal-market/)
- [FTC DoNotPay proceeding and final order](https://search.ftc.gov/legal-library/browse/cases-proceedings/donotpay)
- [NIST AI RMF Generative AI Profile](https://www.nist.gov/publications/artificial-intelligence-risk-management-framework-generative-artificial-intelligence)
- [NIST AI RMF Resource Center](https://airc.nist.gov/)
- [OWASP Top 10 for LLM Applications v2025](https://owasp.org/www-project-top-10-for-large-language-model-applications/assets/PDF/OWASP-Top-10-for-LLMs-v2025.pdf)
- [ICO AI and Data Protection Guidance](https://ico.org.uk/for-organisations/uk-gdpr-guidance-and-resources/artificial-intelligence/guidance-on-ai-and-data-protection/about-this-guidance/)
- [ICO AI and Data Protection Risk Toolkit](https://ico.org.uk/for-organisations/uk-gdpr-guidance-and-resources/artificial-intelligence/guidance-on-ai-and-data-protection/ai-and-data-protection-risk-toolkit/)
- [OpenAI API Data Controls](https://platform.openai.com/docs/models/default-usage-policies-by-endpoint)
- [OpenAI Enterprise Privacy](https://openai.com/enterprise-privacy/)
- [EOIR Policy Manual](https://www.justice.gov/eoir/policy-manual-eoir)
- [EOIR Deadline Appendix](https://www.justice.gov/eoir/eoir-policy-manual/appendices-c)
- [EOIR Delivery, Receipt, and Time Computation](https://www.justice.gov/eoir/policy-manual-eoir/part-II/icpm/chapter-2-1)
- [W3C WCAG 2.2 Overview](https://www.w3.org/WAI/standards-guidelines/wcag/)

## 22. Gate verdict

**HOLD.** Research support can continue under its existing lawyer-review boundary. Legal assistance and supervised advice remain unreleased until the cell-specific gates above pass. The first eligible release candidate should be a narrowly defined commercial or civil research/assistance cell; immigration and criminal advice remain behind the higher critical-risk gates.
