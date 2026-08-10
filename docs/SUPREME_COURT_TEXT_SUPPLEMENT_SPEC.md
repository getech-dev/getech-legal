# SupremeCourt.gov Text Supplement Specification
Status: deferred follow-up work
Recorded: 10 August 2026

## Purpose

SupremeCourt.gov is a supporting enrichment and fallback source for relevant U.S. Supreme Court authorities. It is not the first search provider and does not replace CourtListener.

The integration exists to obtain authoritative, complete Supreme Court opinion text when a relevant CourtListener result is missing, metadata-only, snippet-only, truncated, or otherwise materially incomplete.

## Retrieval order

1. Search CourtListener normally, including lawyer-supplied authorities and independent issue searches.
2. Identify relevant U.S. Supreme Court results.
3. Attempt CourtListener full-opinion retrieval.
4. If CourtListener supplies materially complete text, retain it and do not make an unnecessary SupremeCourt.gov request.
5. If CourtListener text is absent or incomplete, resolve the authority through SupremeCourt.gov by docket, citation, and normalized case name.
6. Require cross-source identity agreement before using the official text.
7. Preserve CourtListener search, citation-network, treatment, and provenance metadata while using the official Court text as the preferred text representation.
8. If neither provider supplies usable text, disclose the unresolved text gap and do not use metadata or a snippet as proposition evidence.

## Official-source support

- Discover current and archived releases from `https://www.supremecourt.gov/xmls/`.
- Retrieve official slip-opinion PDFs and later preliminary-print or U.S. Reports versions when available.
- Record docket, normalized case name, citation, decision date, revision date, official URL, retrieval time, content hash, version type, and extraction status.
- Detect and refresh revised slip opinions without silently changing an existing research receipt.
- Preserve separable majority, plurality, concurrence, dissent, syllabus, and order material where the source permits reliable separation. A syllabus must not be represented as the Court's holding text.

## Acceptance tests

1. Complete CourtListener text: no supplementation request is made.
2. Snippet-only or fragmentary CourtListener result: official text is fetched and attached to the same canonical authority.
3. CourtListener miss: a relevant official opinion may supplement the run after strict identity resolution.
4. Docket, name, citation, or date conflict: supplementation is rejected and the conflict is disclosed.
5. Revised slip opinion: the new checksum/version is stored and the prior receipt remains reproducible.
6. Opinion parts: majority, concurrence, dissent, and syllabus are not blended or misattributed.
7. Official service timeout or parsing failure: the run degrades without losing CourtListener evidence and reports the limitation.
8. Provenance: the lawyer can see CourtListener as discovery metadata and SupremeCourt.gov as the official text supplement.
9. Evidence verification: only retained full passages—not metadata or search snippets—may support legal propositions.
10. Supplied-authority workflow: an uploaded Supreme Court opinion is still treated as an untrusted lead until independently matched to an approved repository record.

## Deferred implementation work

- SupremeCourt.gov XML/current/archive discovery adapter.
- Docket/citation/name resolver and strict cross-source matcher.
- Official PDF/XML acquisition, extraction, caching, checksums, and revision tracking.
- Opinion-part classification and text-completeness scoring.
- Canonical-authority merge and dual-provider provenance.
- UI disclosure of supplementation and unresolved identity/text conflicts.
- Deterministic, live-provider, and end-to-end regression coverage listed above.
