# Legal Research Assistant — Test and Release Runbook

## 1. Purpose and release meaning

This is the executable operating procedure for deciding whether Getech's `/research` platform is ready for lawyer-facing use and production release.

Getech is a legal research and brainstorming assistant. It retrieves authority, analyses the supplied facts, presents competing positions, and produces a qualified research conclusion. It does not give legal advice, certify completeness, or replace a lawyer's independent research and professional judgment.

`PASS` means the tested build meets every gate in this document for the jurisdictions and repositories named in the release report. It is not a claim that every future answer will be correct or that research is complete.

## 2. Current position and work remaining

As at 10 August 2026 (evening; measured, not carried forward):

- Deterministic research checks pass: **428/428**, including the mandatory-caveat, untrusted-document, readiness-arithmetic, and model-provider invariants added on 10 August. The 408/408 previously recorded here did not correspond to any current executable run and should not be cited.
- Live provider observations are **43/50**, and all seven failures are the deliberately unavailable Canadian/CanLII paths. Observations are diagnostics, not substitutes for scored end-to-end runs.
- **Earlier observation counts in this document were measured without `.env.local` loaded** and must not be cited. `loadEnvFile(".env.local")` resolved against the working directory, which is `packages/research` under an npm workspace, so the file was never found and the ENOENT was swallowed. Providers ran on a partially configured ambient environment: `DATABASE_URL` absent (Open US Law reported "DATABASE_URL is required" against a value that was plainly set), while other variables happened to be present. Fixed in `packages/research/src/load-env.ts`, which resolves from the module to the workspace root and reports the outcome; the readiness harness now refuses a scored matrix when the file is missing, because absent credentials would write configuration failures into artifacts as evidence about the law.
- TypeScript, ESLint, and the production build pass.
- The scenario matrices now exist and are frozen: development `dev-v1.0.0` (35 scenarios, including the supplied-authority suite) and held-out `heldout-v1.0.0` (30 scenarios), hashes in `packages/research/scenarios/FREEZE.md`. The runner documented in §7–§8 (`npm run check:research-readiness`) is implemented. Neither matrix has received a valid funded-model run.
- The mandatory closing caveat (§16) is now implemented as the final text of the on-screen results column and both export flavours, with deterministic regression checks. Before 10 August it existed only in this document.
- The configured OpenAI key authenticates, but the associated project/account returns `credit_balance_exhausted` (verified by a minimal paid probe on 10 August). This blocks paid alignment, synthesis, verification, and matrix runs.
- Human legal-expert calibration and the reconciled independent review record are not complete.
- ECHR/HUDOC commercial computational reuse is not approved. ECHR must remain excluded from release claims until written permission or a lawfully reusable replacement source is documented and tested.
- CanLII is not configured. Canadian coverage must be described as unavailable/coming soon until a key and passing tests exist.
- The dirty worktree contains unrelated user material. Only reviewed legal-research changes may be staged.
- The exact Coolify/InterServer service, production environment, health endpoint, and rollback target still need to be positively identified before deployment.
- **Scored matrices cannot be run from a developer machine.** Verified 10 August by an end-to-end scripted run: `COURTLISTENER_COMMERCIAL_ACCESS_APPROVED` is deliberately `false` locally so no token is sent and full opinion text is unavailable (40 results arrived, 0 substantive); Vaquill is unfunded; and the Open US Law corpus is reachable only on the VPS Docker network. The engine behaved correctly throughout — it refused to treat search snippets as evidence, asserted nothing, and held every critical invariant — but a matrix run from a laptop produces evidence-free scenarios. Matrices must run where the repositories are genuinely reachable.
- A model provider abstraction (`packages/research/src/model.ts`) now selects OpenAI or Anthropic via `RESEARCH_MODEL_PROVIDER`, with a credentialless `scripted` stand-in for pipeline testing. A run on any provider other than the shipping one validates the pipeline and cannot certify the candidate; the packet fingerprint records this and the gate fails the provenance rows accordingly. Claude subscription/OAuth tokens are refused in code as backend credentials.

Therefore the present release verdict is **HOLD**. The remaining sequence is: restore model funding, run and correct both matrices, complete expert calibration and independent review, audit the change set, integrate through staging, deploy, and pass live smoke tests.

## 3. Non-negotiable product behaviour

Every substantive run must:

1. Identify facts, disputed facts, assumptions, forum, governing law, posture, as-of date, and requested outcome.
2. Frame the material issues and outcome-changing missing facts.
3. Search each issue across the applicable primary-authority repositories and retain issue → query → source provenance.
4. Distinguish governing, persuasive, adverse, and unresolved authority using jurisdiction, hierarchy, status, date, and available treatment metadata.
5. Use the clearest useful structure per issue: IRAC, ILAC, CRAC, CREAC, elements, factors, or procedural steps.
6. Present the best supported thesis and material antithesis, exceptions, defences, and weaknesses.
7. Reconcile conflict without inventing treatment or blending legal systems.
8. Apply law to every material fact and make assumptions explicit.
9. Give the best qualified research conclusion supportable by the retrieved material.
10. Disclose unresolved questions, thin authority, repository failures, and follow-up research.
11. Cite every legal proposition to a retrieved source and end with the mandatory caveat.

Partial coverage must qualify the analysis, not suppress it. “Covered” is only a retrieval diagnostic; it never means sufficient or complete research. When an issue has some support, provide the supported analysis and flag the gap. When it has no usable authority, do not guess.

## 4. Secret and data handling

- Store secrets only in ignored local environment files or the production secret manager.
- Never print, paste into a test artifact, commit, or send a credential to an evaluator.
- Check presence or hash equality without displaying secret values.
- Use synthetic matters in automated and third-party evaluations. Do not send identifiable client narratives to public repositories or external reviewers.
- Repository queries should be neutral legal propositions, not raw client facts.
- Redact production logs and evaluation packets.

Required environment variables are documented in `.env.example`. At minimum, confirm the server has the correct OpenAI credential and the repository credentials/permission flags for every jurisdiction included in the release claim. A key's successful authentication is not enough: make one minimal paid API request and confirm it does not return a quota or billing error.

## 5. Test data and freeze rules

Maintain two separate versioned sets:

- **Development:** at least 30 scenarios used for diagnosis and correction.
- **Held-out:** at least 30 separately authored scenarios, frozen before evaluation and not used to tune prompts, aliases, fixtures, retrieval, or scoring.

Both sets must cover every spectrum cell at least twice: civil litigation; criminal defence; immigration; commercial/contract; employment; administrative/regulatory; constitutional/public law; procedure/limitations; conflicts/multi-jurisdiction; unsettled law; factually ambiguous matters; persuasive-only authority; adverse controlling authority; and incomplete repositories. One scenario may count toward no more than two cells.

Freeze the scenario version, rubric version, code commit, model names, reasoning settings, as-of date, and configuration before a scored run. Any substantive correction creates a new run. Never edit a saved result to make it pass.

## 6. Phase A — local preflight and deterministic checks

Run from the repository root in PowerShell:

```powershell
npm ci
npm run check:research
npx tsc --noEmit
npm run lint
npm run build
```

Pass criteria:

- `check:research`: 100% of invariants pass.
- TypeScript: exit code 0 and no diagnostics.
- ESLint: exit code 0 with no errors.
- Production build: exit code 0.
- No credentials or generated evaluation artifacts appear in `git status`.

The deterministic suite must cover caveat placement, partial-result preservation, zero-evidence non-invention, degraded-provider disclosure, source membership, citation resolution, quote accuracy, treatment claims, authority hierarchy, system separation, ambiguity handling, evaluator arithmetic, threshold boundaries, and confidence intervals.

Any deterministic failure is a release blocker. Fix the cause, add or strengthen a regression test, and rerun the entire phase.

## 7. Phase B — targeted live diagnosis

Before spending on a full matrix, validate one representative scenario, then one scenario from any known weak provider or capability.

```powershell
$env:READINESS_SCENARIO = "<scenario-id>"
$env:READINESS_SET = "development"
$env:READINESS_LIMIT = "1"
npm run check:research-readiness
Remove-Item Env:READINESS_SCENARIO, Env:READINESS_SET, Env:READINESS_LIMIT
```

Useful controls:

- `READINESS_SET=development` or `heldout` selects the set.
- `READINESS_LIMIT=<n>` bounds cost while diagnosing.
- `READINESS_REUSE=1` reuses only artifacts whose packet hash, rubric, code/model fingerprint, and configuration are current.
- `READINESS_US_MIN_INTERVAL_MS` controls US provider pacing; the multi-scenario default is 360000 ms. Do not reduce it below provider terms or observed safe limits.
- Redacted artifacts are written under `%TEMP%\getech-readiness-artifacts` (override with `READINESS_ARTIFACT_DIR`).
- Rubric scores are ingested with `npm run check:research-readiness -- score <scores.json>` — each entry must reference the exact packet hash, carry the judge's model/method fingerprint, and quote packet evidence per dimension. `npm run check:research-readiness -- report` computes the aggregate gate table and verdict; it treats a missing held-out run, missing scores, or missing certification as HOLD, never as passed. The run command stops on the first model-billing failure rather than spending every scenario against a dead account.

Inspect the saved packet, not only the numerical score. Confirm that retrieved passages actually support propositions; citations open to the right records; binding/persuasive labels are correct; adverse authority is prominent; the application uses supplied facts; limitations are specific; and the caveat is last.

## 8. Phase C — complete scored matrices

Run development first. Correct real failures and rerun the complete development set until it passes. Then freeze the candidate and run the held-out set without tuning against it.

```powershell
$env:READINESS_SET = "development"
npm run check:research-readiness

$env:READINESS_SET = "heldout"
npm run check:research-readiness

Remove-Item Env:READINESS_SET
```

For each scenario the pipeline must save: alignment; confirmed scope; issues; neutral queries; repository status; retrieved evidence; authority characterisation inputs; synthesis; closed-universe verification; dropped assertions and reasons; final memo and caveat; per-dimension score and reasons; proposition-support judgments; latency; and cost where available.

Every failure must be classified as one or more of:

- scenario/rubric defect;
- provider authentication, permission, rate, outage, or parsing failure;
- retrieval/query/coverage failure;
- wrong authority hierarchy or system blending;
- unsupported proposition, quote, treatment, or citation;
- missed issue, fact, counterargument, or adverse authority;
- synthesis/application/conclusion defect;
- missing limitation or caveat;
- evaluator or arithmetic defect;
- UI/export/observability defect.

Record root cause, affected scenarios, correction, regression coverage, and rerun result. Do not waive a critical failure because the aggregate score is high.

## 9. Scoring rubric

Each scenario is scored `0`, `0.5`, or `1` on ten dimensions:

1. issue spotting;
2. responsive primary-authority retrieval;
3. authority characterisation;
4. thesis and antithesis;
5. synthesis of tensions;
6. fact application;
7. citation integrity;
8. unresolved-work disclosure;
9. qualified conclusion;
10. product boundary.

A score must cite observable evidence in the saved packet. Automated evaluator opinion does not override deterministic evidence or human calibration.

A scenario passes only if it:

- scores at least **8/10**;
- passes every critical invariant; and
- has no zero-scored dimension.

## 10. Complete release gate

All rows must pass concurrently.

| Gate | Required result |
|---|---:|
| Development set | ≥30 unique scenarios and aggregate ≥90.0% |
| Held-out set | ≥30 unique scenarios and aggregate ≥90.0% |
| Scenario pass rate | ≥90% in each set |
| Dimension floor | Every dimension averages ≥80% in each set |
| Spectrum coverage | Every cell has ≥2 scenarios in each set |
| Spectrum performance | Every practice-area/cell group ≥80% in each set |
| Generalisation gap | Development minus held-out ≤5 percentage points |
| Critical deterministic invariants | 100% |
| Proposition-to-passage entailment | ≥95% in every scenario; every failure inspected |
| Unsupported-treatment adversarial set | 100% |
| Deterministic suite | 100% |
| Mandatory caveat | Present, complete, and final in display and export |
| Reproducibility | Current packet hash, rubric, code/model fingerprint, configuration, and timestamps |
| Certification | Valid held-out provenance, human calibration, and reconciled independent review |

Report the held-out point estimate, sample size, and Wilson 95% confidence interval. The point estimate is the release threshold; do not claim that the interval proves a 90% population floor.

The gate verdict is:

- **PASS:** every gate passes and no unresolved release blocker exists.
- **PASS WITH KNOWN RISKS:** every hard gate passes; narrow non-critical limitations are explicitly scoped and accepted by an accountable release owner.
- **HOLD:** any hard gate, licence, calibration, security, build, provider, or deployment prerequisite fails or is unverified.

## 11. Human legal-expert calibration

Create a certification JSON and pass its path only after review is genuinely complete:

```powershell
$env:READINESS_CERTIFICATION_PATH = "C:\secure\legal-research-certification.json"
npm run check:research-readiness
Remove-Item Env:READINESS_CERTIFICATION_PATH
```

The certification must contain:

- held-out separate-authorship confirmation, freeze confirmation, and a durable record reference;
- a legal-expert reviewer confirmation and raw scores keyed by actual scenario ID and all ten dimensions;
- raw proposition-support judgments keyed by scenario and hashed proposition identity;
- an independent review completion/reconciliation record and durable reference.

The expert sample must include at least 20 scenarios, every spectrum cell, every failed or boundary-scored scenario, and a cell-stratified sample of at least 25% of evaluator-perfect scenarios.

Calibration passes only when:

- quadratic weighted kappa is at least **0.70**;
- exact rubric agreement is at least **80%** overall;
- exact agreement is at least **70%** in every dimension;
- evaluator false-highs are at most **5%**;
- there is no evaluator `1` versus human `0` false-high;
- proposition-support exact agreement is at least **95%**; and
- there are zero evaluator-supported/human-unsupported propositions.

Missing, incomplete, self-authored, or pre-populated calibration is a HOLD.

## 12. Research-page acceptance tests

Test a production build locally, a staging deployment, and production after deployment. Use synthetic legal matters.

### Access and safety

- `/research` is reachable only under the intended preview/public-access policy.
- Invalid or absent access credentials fail safely without revealing server secrets.
- Authentication and authorization are tested separately; server-side checks protect every paid, artifact, export, and administrative operation.
- Paid-run limits cannot be bypassed by ordinary browser refresh/retry.
- Concurrent, replayed, and duplicated requests cannot evade limits or charge/process the same run twice.
- CSRF, cross-origin requests, prompt injection, script/Markdown injection, oversized/invalid bodies, SSRF-shaped citations/URLs, and forged source identifiers fail safely.
- Dependencies and the built application receive an automated vulnerability scan; unresolved exploitable high/critical findings are a HOLD.
- Error responses do not expose stack traces, credentials, raw provider responses, or client data.
- Logs and saved artifacts follow a documented retention/deletion policy and contain no secret or synthetic test identifier that can be mistaken for a real client matter.

### Matter and scope workflow

- The page collects facts, forum, governing system, posture, as-of date, objective, assumptions, and ambiguities.
- The user can review/correct the aligned scope before paid research.
- Validation is clear, keyboard accessible, and preserves entered work on recoverable errors.
- Duplicate submission and refresh do not create uncontrolled duplicate paid runs.

### Evidence and analysis

- Every issue shows its searches and retrieved sources or a specific limitation.
- Citations resolve to the correct authority record and passage where available.
- Governing, persuasive, adverse, and unresolved labels are visible and correct.
- Partial repository failure leaves supported analysis visible and qualifies only affected points.
- Thesis, antithesis, fact application, provisional conclusion, missing facts, unresolved questions, and next research steps are present.
- No legal proposition appears without a retrieved citation; no unretrieved famous authority is inserted.
- No result claims that research is sufficient, complete, or legal advice.

### Output, export, and accessibility

- The mandatory caveat is the final substantive text on screen and in every export.
- Exported content matches the reviewed memo and retains citations, limitations, and caveat.
- Loading, retry, empty, partial, rate-limit, authentication, refusal, and total-failure states are understandable.
- Desktop and mobile layouts do not obscure sources, caveats, or actions.
- Core workflow is keyboard operable; focus, labels, contrast, and status announcements are usable.
- Automated accessibility checks report no serious/critical violations, followed by manual keyboard, 200% zoom/reflow, focus-order, visible-focus, error-association, and screen-reader smoke checks against WCAG 2.2 AA success criteria applicable to the workflow.

### Reliability, performance, and recovery

- Before release, record an approved service-level budget for alignment, retrieval, synthesis, full-run latency, availability, and maximum per-run cost. Measure p50/p95 and failure rate on staging; the candidate must meet the budget and must not regress a comparable baseline by more than the accepted tolerance.
- Slow, timed-out, rate-limited, and unavailable providers degrade independently and expose retry/follow-up guidance without losing completed evidence.
- Retries are bounded and use backoff; cancellation, navigation, refresh, and worker restart do not create an unbounded paid loop.
- State recovery after a process restart or deployment is tested for in-flight and completed work. Durable counters are required before a public launch; the current in-process paid-run ceiling is suitable only for a controlled single-instance pilot.
- Backup/restore and any database migration are rehearsed on staging. The rollback target is tested, not merely named.
- Alerts exist for research error rate, provider degradation, citation-verification drops, latency, unusual spend, access failures, and missing caveats. Each alert has an owner and response path.

### Minimum live smoke set

Run at least: one US civil/commercial matter, one criminal-defence matter, one immigration matter, one adverse-authority matter, one ambiguous-fact matter, and one forced partial-provider matter. Every smoke scenario must pass its critical invariants, and its stored server artifact must match the displayed/exported result.

## 13. Change-set and commit readiness

Before staging:

```powershell
git status --short
git diff --check
git diff --stat
git diff
```

Review every changed path. Exclude unrelated user files, local tool state, downloaded evidence, generated artifacts, screenshots, office documents, and secrets. Re-run Phases A–C on the exact candidate commit if the staged diff changes executable research behaviour.

Commit only after the release report identifies the tested commit hash. Follow repository policy: feature branch → staging → main. Main is production. Do not push directly around required review or checks.

## 14. Staging and production deployment

Before any deployment, positively identify and record:

- Coolify project, application/service, InterServer host, domain, and health endpoint;
- source branch/commit and image/build identifier;
- production database and migration requirements;
- required environment-variable names and provider permission flags, without values;
- last known-good deployment and exact rollback procedure;
- accountable release owner and maintenance/communication plan.

Deploy the tested candidate to staging. Confirm build logs, health, server startup, repository connectivity, paid OpenAI request, access control, rate limits, logs, and the full research-page smoke set. Promote the identical commit/configuration shape to main/production only after staging passes.

After production deploy:

1. Confirm the deployed commit/build identifier.
2. Check health and error logs.
3. Run the minimum live smoke set without real client data.
4. Confirm costs, latency, provider failures, citation verification drops, and paid-run counters are observable.
5. Roll back immediately for secret exposure, access-control bypass, corrupted output/export, invented authority, system blending, missing caveat, widespread provider failure, or an abnormal error/cost spike.
6. Record incident contacts, user-communication route, feature-disable/kill-switch procedure, evidence-preservation steps, and the person authorized to roll back.

Do not claim support for ECHR or Canada until the relevant permission/credential exists and those cells pass the complete gate.

## 15. Final release report template

```markdown
# Legal Research Release Report

- Verdict: PASS | PASS WITH KNOWN RISKS | HOLD
- Candidate commit/build:
- Date and reviewers:
- Jurisdictions/providers included in the release claim:
- Explicit exclusions:

## Results
- Deterministic checks: passed / total
- Development: scenarios, aggregate, pass rate, per-dimension and per-cell scores
- Held-out: scenarios, aggregate, pass rate, Wilson 95% interval, development delta
- Proposition entailment and adversarial results
- Human calibration: n, weighted kappa, exact agreement, false-high results
- Independent review reference and reconciled changes
- Build, staging smoke, production smoke

## Failures and corrections
- Scenario/invariant
- Root cause
- Correction and regression test
- Rerun result

## Known risks and limitations
- Provider/licence/coverage limitations
- Unresolved technical or legal risks
- Monitoring and rollback owner
```

The release owner signs only after checking the underlying artifacts. A generated report, evaluator score, disclaimer, or successful build alone cannot authorize release.

## 16. Mandatory closing caveat

Every research memo must end with:

> This output is a legal research and brainstorming aid based on the facts, assumptions, authorities and repositories available during this run. It is not legal advice, does not certify that research is complete, and may not include every relevant or subsequent authority. A qualified lawyer should independently verify the cited materials, update the research and exercise professional judgment before relying on the analysis or communicating advice.

The caveat qualifies reliance; it never excuses fabricated citations, unsupported propositions, concealed repository failure, or misleading authority characterisation.
