# US official authority fallback

Status: 70% — fallback and bounded category retry verified; live UI and final review in progress.

## Outcome and boundaries

Retain repository retrieval and citation corroboration. When a web lead cannot
be supplied as usable repository text, fetch the original official publication
and admit only text whose identity is independently checked. A repository miss
must not automatically veto an official publication. Canada enablement, corpus
ingestion, production deployment, and a comprehensive citator are out of scope.

## Specification

- The web scout returns identifiers and an official URL observed in hosted web
  search. Require search and retain its source list; model-invented URLs are not
  eligible. Web summaries are never evidence.
- A separate `officialus` provider fetches only curated official publisher hosts.
  Each registry entry declares state/federal scope and material classes. This is
  an extensible registry, not a claim of all-state coverage.
- Enforce HTTPS, public DNS addresses pinned to the connection, no credentials
  or nonstandard ports, bounded redirects revalidated at every hop, bounded
  response bytes, timeouts and cancellation. Parse HTML and text PDFs; fail
  explicitly on unavailable, scanned, oversized or ambiguous documents.
- Check the requested authority against the fetched publication using structured
  extraction and exact supporting spans. Capture identity, material class,
  applicable date/version language and retrieval timestamp. Do not infer current
  validity, binding force, or treatment from an official hostname. Uncertain
  identity is rejected; absent effective-date information is disclosed.
- Retain provenance separately from evidence. Existing issue relevance, source
  selection, citation checks, and proposition verification still apply. Official
  text remains untrusted input and receives no reviewed authority roles by fiat.
- Share a per-run fallback budget across initial and gap scouts. Record attempted,
  accepted and failed fetch counts and bounded failure reasons without leaking
  unverified citations into lawyer-facing output. Default ceilings: four official
  documents and one category-gap retry; feature flags allow immediate rollback.
- After authority-category assessment, use missing legal categories (not factual
  unknowns) to direct one follow-up scout. Merge/deduplicate, review new evidence,
  and recompute coverage. Never loop until a model says coverage is complete.
- Local UI testing uses an explicit loopback-bound development launcher with
  existing auth-off settings. Production auth code remains unchanged. No fake
  production session or production database writes for testing.

## Ordered implementation and checkpoints

1. [x] Official publisher transport, identity checks and provenance types;
   focused security/parser/identity tests and typecheck; checkpoint commit.
2. [x] Scout provenance, repository-first fallback and bounded category retry;
   mocked end-to-end tests, diagnostics and verification; checkpoint commit.
3. [ ] Local development launcher, browser verification and public-source smoke
   tests; final review and evidence; checkpoint commit.

## Acceptance evidence

Baseline: 27 existing scout checks and three mocked scout-to-targeted scenarios
passed. A citation-confirmed case with missing repository text produced zero
sources. Working checkout's relevant retrieval files matched this worktree.

Required: repository success avoids fallback; missing repository text can admit
matching official text; mismatched identities, unobserved URLs, nonofficial hosts,
private addresses, unsafe redirects and invalid documents cannot enter evidence;
one missing-category retry only; final synthesis/verifier receive fetched text;
partial failures retain existing evidence; local UI runs without login; production
auth protections remain intact. Offline tests demonstrate behavior, not legal
recall. Live smoke tests demonstrate only the publications actually fetched.

## Risks and review

Official sites vary in layout, robots/access policy, PDF quality and publication
dates. Identity extraction is model-assisted and fallible; exact-span grounding,
publisher scoping and conservative rejection reduce but do not eliminate risk.
Never present retrieval as proof of current legal validity. Preserve existing
per-document licensing controls; do not create a cross-matter full-text archive.

World-class review: plan and diff review requested through the local Claude
review script; reconcile findings against tests. No deployment or push authorized.

### Checkpoint 1 evidence

Official publisher/transport/identity checks pass; research TypeScript passes.
Tests include exact-host lookalikes, nonstandard ports, credential URLs, private
and reserved IPv4/IPv6, cross-origin/cross-jurisdiction redirects, missing text,
fabricated identity/operative/version spans, wrong section and absent-date
disclosure. PDF parsing runs in a terminable child process with a 128MB V8 heap,
10-second limit, 500-page ceiling and rejection of pages with fewer than 30 nonwhitespace chars.
The parser process receives no API credentials; this is not an OS sandbox.
The conservative PDF rule may reject legitimate blank pages; no OCR is claimed.

Claude plan review ran. Confirmed implementation requirements: exact host match,
connection IP pinning, hop-by-hop host/address checks, grounded spans and atomic
budget reservation. These are implemented or scheduled in checkpoint 2. Its
HOLD on unimplemented acceptance criteria is expected at the plan stage. Access
policies and end-to-end budget tests remain for the final review.

### Checkpoint 2 evidence

Offline assertions verify observed search URLs, forced hosted search, repository
success avoiding fallback, missing text accepting independently checked original
text, shared four-attempt cap under eight concurrent calls, identity rejection,
rollback flags, and text reaching synthesis and proposition verification.
The actual engine test executes initial assessment, exactly one category retry,
source merge, governing-text coverage reassessment and source selection.
Existing 27 scout invariants pass. Later observed URLs can recover earlier
failed identities; separate rules in one publication may each be checked within
the shared attempt limit. Retry evidence receives priority for role review.

Live smoke: the official Loper Bright PDF was fetched and accepted with original
contiguous identity/operative/court/version spans. PDF line-wrap hyphens are
mapped back to original spans; no paraphrase or ellipsis stitching is allowed.
A Washington URL timed out; an older Texas court PDF returned 403; the Texas
code URL returned a JavaScript shell. These demonstrate actual coverage limits.
