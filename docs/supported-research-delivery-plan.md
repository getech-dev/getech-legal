# Supported research delivery

Status: 100% — implemented and verified; PASS WITH KNOWN RISKS for this bounded delivery change.

## Outcome

Give the lawyer the answer the retrieved text supports, with citations and a
downloadable memo. Provider outages and incomplete coverage belong in concise
research notes, not an all-or-nothing failure screen. Never invent an answer
when no responsive proposition survives independent verification.

## Baseline

The official fallback retrieved Delaware Rule 15(a), but the API's fixed minimum
of two usable authorities stopped drafting. Synthesis already permits supported
partial answers and independent proposition verification already removes
unsupported claims. Provider degradation and dropped claims set `insufficient`,
which conflates a useful limited answer with no answer. Provider details also
render raw HTTP/JSON diagnostics and overflow the results panel.

## Specification

- Replace the two-authority drafting minimum with the existing substantive-text
  test: one usable authority may enter synthesis. Metadata-only/empty evidence
  cannot. Source count never establishes whether a legal conclusion is supported.
- Keep closed-universe citation checks, independent proposition verification,
  jurisdiction constraints, refusal behavior, paid-use guards and production
  persistence protections. Withhold failed propositions; retain supported work.
- Add a deterministic delivery summary distinguishing an answer, a limited
  answer, and no verified legal answer. Compute it after verification from
  retained findings and cited memo propositions, never from retrieval counts or
  the model's self-rating. Retain legacy insufficiency fields for compatibility.
- Lead the UI with the supported work. Show a short scope notice for limited
  answers and a neat expandable Research notes section containing provider
  availability, unresolved issues and verification limits. No raw provider
  errors, stack traces, credentials, or unverified authority strings in notes.
- Keep coverage disclosures in downloaded output. No export may hide an
  unresolved issue or present a status-only report as verified legal analysis.
- When nothing is supported, show an honest research summary with what prevented
  an answer; never label it a completed legal answer. Do not relax verification
  simply to make the screen appear successful.
- Continue on the existing non-main branch. No production deployment or merge.
  Local auth-free testing remains explicitly development-only.

## Ordered checkpoints

1. [x] Server delivery classification and single-source drafting; offline tests
   through the actual POST handler, including rate limits, mixed verification,
   zero usable sources and no supported claims; checkpoint commit.
2. [x] Answer-first UI and readable research notes; preserve export disclosures;
   responsive UI verification and public-law live run; checkpoint commit.
3. [x] Independent review reconciliation, build/typecheck/focused tests and final
   evidence. Record residual limits rather than claiming universal US coverage.

## Acceptance evidence

Required: one official rule produces cited, independently verified work despite
CourtListener being unavailable; unsupported claims never survive; partial
answers keep explicit unresolved scope; empty/metadata-only evidence never
becomes a legal answer; provider notices contain no raw HTTP payload; memo export
retains limitations; desktop and narrow UI remain readable. The live test must
deliver an answer on screen, not merely an authority on the desk.

## Risks and recovery

One source is sufficient only for what its text supports. Model-assisted
verification remains fallible and does not establish current legal validity or
complete case treatment. A provider outage may leave material issues unresolved.
Revert the scoped commits to restore the prior delivery behavior. External
provider quotas are respected; no retry loop or bypass of paid-use guards.

## Verification and review record

- `npm run check:research-delivery` passes against the actual POST handler with
  offline provider/model responses: one substantive authority during CL429,
  mixed supported/unsupported claims, reversed verifier indexes, incomplete
  check sets, unavailable verifier, memo-only support, empty and metadata-only
  evidence. The last two return HTTP 200, no application problem and an uncited
  status memo without a drafting call.
- HTML/text and generated Word XML retain the supported proposition, provider
  limitation and footnotes while excluding the rejected assertion. React notes
  rendering escapes injected markup and does not expose raw provider diagnostics.
- Fallback/scout and local-development guard suites pass. All-workspace
  typecheck passes after review fixes. Production build passed; subsequent
  changes moved the already-tested metadata gate before the survey branch and
  reconciled delivery counting. Targeted lint has no errors; one pre-existing
  unused `courtListenerObservedAt` warning remains in the client.
- Claude reviewed the plan and implementation, then re-reviewed material fixes:
  **PASS WITH KNOWN RISKS**. Confirmed fixes: metadata-only surveys now share
  the no-answer gate before `dryRun`; counts use only cited substantive sources;
  mixed full-text/metadata citations agree with independent support verification.
- Remaining review hypotheses were checked locally: `splitByUsableText` calls
  `isSubstantive`; every appended disclosure has empty `sourceIds`; `emptyRun`
  initializes verification; both evidence-gap statuses are 200 and asserted by
  POST tests. A possible future change to these contracts is not a current defect.
  Review-packet punctuation artifacts are not present in the source UI strings.
- The old port 3100 had two listening processes and returned legacy presentation.
  A fresh branch preview runs on **127.0.0.1:3114**, with the new server gate and
  client notes confirmed in the generated development bundles. The earlier
  12-authority/8-finding run is not counted as proof of the new UI behavior.

## Live handoff evidence

Fresh preview run `5a7bd9cb-49d3-4561-aa30-a812a00bf6aa` on 7 September 2026:

- A focused, rule-only Delaware Chancery Rule 15(a) query completed through the
  actual UI: 126.6 seconds retrieval, 57.0 seconds drafting/verification.
- The interface delivered a cited memo and **11 verified findings**, based on
  **one cited authority**. It retrieved 12 substantive authorities from 57
  records, correctly avoiding inflation of the answer's supporting-source count.
- Expanded Research notes explained that the US state-law repository was not
  connected and that three draft assertions failed verification. The full scope
  record remains expandable. There was no source-count blocker or raw error panel.
- The live CourtListener connection returned results; CL429 degradation is
  demonstrated by the actual-POST offline test, not claimed for this live run.
  Together these cover the single-source/outage delivery contract and the real
  browser-to-provider-to-verified-memo handoff. This is not a US-wide recall test.
- The Download .docx action created
  `~/Downloads/amendment-of-pleadings-before-trial-2026-09-07.docx` (11,182 bytes).
  Inspection of its actual Word XML confirmed answer text, the disconnected
  repository disclosure and Rule 15 footnotes. The browser automation download
  event timed out, but the saved file independently confirmed the action worked.
- Desktop (1280×900) and mobile (390×844) output and expanded notes were visually
  inspected; mobile document width and scroll width were both 390 pixels.
  Viewport override was reset. The completed preview remains open on port 3114.

Residual limits: local preview has no populated state-law database or durable
history; do not infer production corpus coverage from it. Independent model
verification can still err. A missing provider can leave gaps; the product now
hands over supported work and discloses those limits. At the implementation
handoff, main was unchanged and nothing had been pushed, merged or deployed.

## Pre-merge code review, 7 September 2026

The subsequent user instruction authorizes review, merge and push. Full-branch
review covered official-source network boundaries, evidence verification,
failure delivery, auth/storage exceptions, output packaging and CI.

Confirmed fixes during release review:

- The standalone build contained pdf-parse but omitted its dynamically imported
  `pdf.worker.mjs`. A fixture actually failed from the standalone server working
  directory. Explicit Next tracing includes now package the worker; a fresh
  build and the same PDF extraction/empty-text/abort check pass. CI runs the new
  `check:standalone-pdf` command **after** the production build.
- A provider-only limitation no longer makes the answer headline assert that
  requested scope is incomplete. Notes distinguish availability and verification.
- Mammoth's transitive xmldom dependency was patched from 0.8.13 to 0.8.15;
  `npm audit` now reports zero vulnerabilities. The generated Word document is
  also imported through Mammoth to verify answer and limitation preservation.
- CI now runs the offline local-auth and delivery checks. They do not need a
  build or live credentials; only the separate standalone check needs a build.

Review hypotheses rejected with code/test evidence: `isDegraded` exactly matches
the four handled provider statuses; `covered` is a valid coverage state;
`emptyRun` initializes sweeps and verification; no-answer API tests assert 200;
memo propositions are independently filtered before delivery; the live official
rule run already exercised observed web-search URLs. Official-source storage
remains metadata-only under the existing conservative storage policy.

Local release checks: focused fallback, local-auth, delivery and Word round-trip
tests pass; all-workspace typecheck and production build pass; standalone PDF
test passes after reproducing its failure before the fix. Lint has zero errors
and one existing unused-variable warning. No universal retrieval/citator claim.
The release procedure is to push the reviewed branch, require green Linux CI,
then merge/push main and inspect the configured deployment workflow.

The first branch CI run caught one failing coverage-disclosure invariant: the
new provider wording omitted the existing explicit instruction not to infer
that missing authority does not exist. That instruction is restored once in
the export's provider disclosure, with offline assertions for error, partial,
not-connected and not-licensed states. Focused delivery and fallback tests pass.
