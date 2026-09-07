# Supported research delivery

Status: 55% — server delivery and answer-first UI implemented; browser validation next.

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
2. [ ] Answer-first UI and readable research notes; preserve export disclosures;
   responsive UI verification and public-law live run; checkpoint commit.
3. [ ] Independent review reconciliation, build/typecheck/focused tests and final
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
