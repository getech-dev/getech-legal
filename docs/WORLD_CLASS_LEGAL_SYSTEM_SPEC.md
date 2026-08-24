# Getech Legal: World-Class Practical Legal System Specification

## 1. Product boundary

Getech Legal has three separately gated capabilities:

1. **Research** — finds, ranks, validates, and explains governing and adverse authority.
2. **Legal assistance** — structures matter facts, issues, evidence, deadlines, and draft work product.
3. **Supervised advice** — presents supported options, risks, assumptions, and recommendations through an explicit professional-review workflow.

Academic tutoring, professor mode, autonomous representation, unsupervised filing, and any claim of universal jurisdictional competence are outside scope.

## 2. Non-negotiable invariants

- No generated citation may enter an answer unless it resolves to a canonical authority record.
- No quotation may enter an answer unless its exact text and pinpoint are verified against retrieved authority text.
- Provider failure, missing text, an unresolved relevant date, or an unknown forum may never be represented as absence of law.
- Search-result snippets are discovery metadata, not substantive evidence.
- An issue is not complete because a source count threshold was reached. Every material proposition must be supported.
- Binding, persuasive, contrary, superseded, vacated, repealed, and unknown authority states must remain distinct.
- Facts, allegations, assumptions, inferences, and legal conclusions must remain distinct.
- Advice must expose material uncertainty, missing facts, adverse authority, and required professional review.
- Every production conclusion must be reproducible from a versioned research receipt.

## 3. Authority substrate

### 3.1 Canonical authority record

Every authority must store or derive:

- canonical ID and provider IDs;
- authority type and document hierarchy;
- jurisdiction, court, court level, and geographic scope;
- case name or enactment title and normalized citations;
- publication and precedential status;
- filed, enacted, effective, amendment, repeal, and retrieval dates;
- full text, text source, checksum, and text completeness state;
- official URL and provenance chain;
- parent/child provisions and opinion-cluster membership;
- subsequent history and citing/cited relationships;
- known negative, limiting, distinguishing, or conflicting treatment;
- licensing and computational-use state.

### 3.2 Coverage manifest

Maintain a machine-readable manifest by jurisdiction and source class. It must report present, partial, stale, unavailable, unlicensed, and untested coverage for constitutions, statutes, regulations, procedural rules, case law, local rules, administrative materials, and permitted secondary sources.

### 3.3 Temporal law

Authorities must be resolved as of the matter's legally relevant date. Current text must not silently answer historical questions. Amendments and repeals require version linkage and an explicit temporal-confidence state.

## 4. Provider reliability

### 4.1 CourtListener contract

- Treat v4 search `opinions[]` entries as descriptors and highlighted snippets.
- Preserve nested opinion IDs and download URLs in internal records.
- Retrieve substantive text through an approved authenticated opinion endpoint or a separately licensed/official full-text source.
- Never promote a snippet to substantive evidence.
- Filter and rank by the actual governing court hierarchy before general relevance.
- Resolve clusters, sibling opinions, opinion type, publication status, and subsequent history.
- Use shared account-wide request reservations; never silently exceed provider quotas through per-process fallback.
- Surface `metadata-only`, `text-unavailable`, `rate-limited`, `provider-failed`, and `complete` distinctly.

### 4.2 Open US Law

- Verify database connectivity at startup and continuously.
- Support exact jurisdiction/provision retrieval before vector search.
- Combine lexical and vector search.
- Explain empty results with query, jurisdiction, filters, corpus snapshot, and database health.
- Track latency, timeouts, recall, and embedding/text version compatibility.

### 4.3 Federal providers

- Add exact citation and title resolution for GovInfo and eCFR.
- Separate current CFR text, historical versions, Federal Register rulemaking history, and codified authority.
- Prevent broad keyword matches from outranking exact provisions.

### 4.4 Degraded operation

Every provider call emits a structured receipt containing attempted query, filters, status, result count, substantive-text count, latency, retry state, and failure category. Optional providers that were never attempted do not poison coverage; attempted partial or failed providers degrade affected propositions.

## 5. Retrieval architecture

Each confirmed issue runs all applicable lanes:

1. **Citation resolution** — explicit citations and normalized variants.
2. **Anchor-authority discovery** — reviewed doctrine vocabulary and canonical starting authorities.
3. **Lexical retrieval** — exact phrases, defined terms, names, sections, and citation-aware full text.
4. **Semantic retrieval** — fact-pattern and doctrinal similarity.
5. **Hierarchy retrieval** — controlling court and governing enactments first.
6. **Citation-graph traversal** — authorities relied upon, later applications, and treatment.
7. **Adversarial retrieval** — contrary authority, exceptions, bars, waiver, preservation, conflicts, and unfavorable analogies.
8. **Targeted gap search** — additional searches generated only for unsupported material propositions.

Results are fused and reranked using exactness, proposition responsiveness, authority weight, forum fit, temporal fit, precedential state, treatment, text completeness, and independent corroboration. Popularity may break near-ties but may not displace controlling authority.

## 6. Issue and proposition model

Each matter is decomposed into:

- forum, governing systems, legally relevant dates, posture, requested outcome;
- claims, defenses, remedies, procedures, deadlines, and standards of review;
- rule propositions, elements, exceptions, burdens, and counterpropositions;
- factual predicates and unresolved factual questions.

Each material proposition has:

- normalized text;
- proposition type;
- required authority class;
- supporting authority IDs and exact supporting passages;
- contrary authority IDs and passages;
- authority-weight and temporal assessment;
- verification state and explicit gaps.

Issue states are `verified`, `provisionally-supported`, `thin`, `contested`, `authority-conflict`, `temporally-uncertain`, `provider-failed`, `budget-exhausted`, and `uncovered`. Only `verified` satisfies the final research gate.

## 7. Independent verification

Generation and verification must be separate stages. The verifier must check:

- authority identity and citation resolution;
- quotation and pinpoint accuracy;
- entailment between authority passage and attributed proposition;
- court hierarchy and precedential weight;
- subsequent and negative treatment;
- effective date and applicable version;
- factual provenance and assumption labeling;
- completeness of elements, exceptions, procedure, remedies, and adverse authority;
- mathematical and deadline calculations;
- consistency between conclusion, confidence, and unresolved gaps.

The verifier may remove or downgrade a proposition but may not invent replacement authority. Failed verification returns the matter to targeted gap search or stops release.

## 8. Research output

A completed research product contains:

- scope and assumptions;
- issue tree;
- short answer per issue;
- rules with binding authority;
- application separated from record facts;
- adverse authority and counteranalysis;
- procedural and remedial considerations;
- unresolved facts and research gaps;
- authority table with hierarchy, status, date, treatment, and pinpoints;
- provider and search receipt;
- explicit gate verdict.

## 9. Legal-assistance capability

- Matter chronology with source provenance.
- Party, relationship, claim, defense, and remedy maps.
- Element-to-fact and element-to-evidence matrices.
- Document and discovery gap lists.
- Deadline calculation with rule, trigger, timezone, exclusions, and independent recomputation.
- Interview, deposition, discovery, and hearing preparation.
- Record-grounded correspondence, contract, pleading, and memorandum drafting.
- Privilege, confidentiality, work-product, and tenant boundaries.
- Versioning, comparison, approvals, and immutable audit events.

Drafts must never be represented as filed, served, approved, or final without the corresponding external event and authorization.

## 10. Supervised advice capability

Advice requires:

- resolved client/matter identity, forum, jurisdiction, posture, and relevant dates;
- confirmed factual assumptions and a missing-fact assessment;
- conflicts/scope and professional-review status;
- verified material propositions;
- options with legal basis, factual dependencies, benefits, risks, deadlines, and likely counterarguments;
- an explicit recommendation whose reasoning traces to verified propositions;
- uncertainty and escalation disclosure;
- named reviewer approval for high-impact delivery.

The system must block or narrow advice when the matter is outside validated jurisdiction/practice coverage, controlling authority is unavailable, critical facts are missing, provider failure is material, or professional review is required but absent.

## 11. Security, privacy, and governance

- Tenant isolation, least privilege, encryption in transit and at rest.
- Secret management outside source and logs.
- Matter-specific retention, deletion, export, and legal-hold controls.
- No client data in model training or uncontrolled telemetry.
- Prompt-injection isolation for uploaded documents and retrieved content.
- Malware/type/size controls for attachments.
- Audit events for access, retrieval, generation, verification, approval, export, and deletion.
- Provider data-processing and licensing register.
- Incident response, key rotation, backup restoration, and breach procedures.
- Human override and correction records that do not erase the original audit trail.

## 12. Observability and operations

Dashboards and alerts must cover:

- provider health, authentication, quotas, latency, and error class;
- retrieval recall for anchors and controlling authority;
- full-text versus snippet-only ratios;
- proposition verification and downgrade rates;
- jurisdiction/practice-area pass rates;
- stale authority and temporal uncertainty;
- citation, quotation, and treatment failures;
- model cost, latency, truncation, and refusal;
- confidential-data and access anomalies.

No production fallback may silently weaken a legal correctness or security invariant.

## 13. Evaluation corpus

Create versioned, lawyer-reviewed practical matters spanning civil litigation, immigration, criminal defense, commercial disputes, procedure, evidence, remedies, deadlines, conflicts, temporal law, adverse authority, misleading prompts, and insufficient-fact scenarios.

Each case contains:

- source facts and provenance;
- material issues and propositions;
- expected controlling anchors and material counterauthority;
- governing hierarchy and relevant dates;
- critical omissions and prohibited conclusions;
- minimum sufficient answer and escalation conditions;
- scoring rubric and reviewer identity/version.

Metrics are reported separately by jurisdiction, practice area, authority class, and risk tier. Aggregate scores may not hide a failing cell.

## 14. Release gates

The system is not research-ready for a jurisdiction/practice cell until it achieves:

- zero fabricated authorities;
- 100% citation identity and quotation verification in the gated set;
- 100% retrieval of designated load-bearing authority in critical cases;
- zero false `verified` propositions;
- explicit reporting of every simulated material provider failure;
- correct hierarchy and temporal classification for every critical authority;
- material adverse authority surfaced in the reviewed critical set;
- reproducible receipts for every answer.

Legal-assistance release additionally requires security, provenance, deadline, document-boundary, and audit gates. Advice release additionally requires verified propositions, appropriate scope controls, missing-fact controls, professional-review workflow, and qualified-lawyer approval for the supported cell.

## 15. Dependency-ordered implementation checklist

### Foundation

- [x] Deploy and verify shared provider-rate reservations.
- [x] Make quota-store failure fail safely for shared production accounts.
- [x] Establish CourtListener authenticated opinion access, shared rate control, and fail-safe fragment handling.
- [x] Correct CourtListener opinion-ID, cluster, court, text-completeness, and hierarchy handling.
- [x] Diagnose and correct Open US Law exact/lexical/vector empty-result behavior.
- [x] Add provider health and structured retrieval receipts.

### Authority intelligence

- [x] Define and migrate canonical authority, citation, version, hierarchy, and treatment records.
- [x] Implement exact citation/provision/case resolution for the currently gated US anchors.
- [x] Implement lexical retrieval and hybrid fusion for the Open US Law corpus.
- [ ] Generalize exact authority resolution beyond the reviewed anchor set.
- [x] Implement multi-state and mixed federal/state forum hierarchy retrieval.
- [ ] Implement temporal applicability.
- [ ] Implement citation-graph traversal and adverse-authority search.
- [ ] Add reviewed doctrine packs with provenance and versioning.

### Reasoning and verification

- [x] Define issue/proposition schema and synthesis output.
- [x] Replace the final green path with proposition-level verification states.
- [x] Bind exact supporting passages to propositions mechanically.
- [x] Implement independent citation, quotation, and passage-entailment verification.
- [ ] Implement independent hierarchy, treatment, and date verification before permitting `verified`.
- [ ] Implement targeted gap search and hard stop conditions.
- [ ] Generate reproducible research receipts.

### Practical workflows

- [ ] Implement fact provenance, chronology, and allegation/assumption distinctions.
- [ ] Implement element/evidence and discovery-gap matrices.
- [ ] Implement independently verified deadline calculations.
- [ ] Implement record-grounded drafting with approval states.
- [ ] Implement advice options, risk, recommendation, scope, and professional-review gates.

### Security and operations

- [ ] Complete tenant, access, encryption, secret, retention, legal-hold, audit, and attachment controls.
- [ ] Add prompt-injection and hostile-document defenses.
- [ ] Add operational dashboards, alerts, backup restoration, and incident drills.

### Evaluation and release

- [ ] Convert current complex scenarios into versioned gold cases.
- [ ] Build jurisdiction/practice/risk-stratified practical evaluation corpus.
- [ ] Add deterministic, live-provider, mutation, degradation, security, and end-to-end suites.
- [ ] Run independent review and reconcile confirmed findings.
- [ ] Run the complete suite only after review fixes land.
- [ ] Publish cell-specific gate verdicts; do not publish a global readiness average.
