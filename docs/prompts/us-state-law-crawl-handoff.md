# Handoff prompt — official US state-law and regulation index

You are continuing work in `C:\Users\Ife\Desktop\getech-legal`, a Next.js monorepo for GE Tech's source-grounded legal research pilot. Read `AGENTS.md` and the relevant Next.js docs in `apps/web/node_modules/next/dist/docs/` before editing. Inspect the repository and current git state first; preserve unrelated user changes.

## Objective

Design and implement the foundation for our own US state statutes and administrative-regulations ingestion/indexing pipeline, using official government sources rather than depending on Vaquill. Begin with New York, Texas, and Arizona, but make the source adapter contract extensible to all 50 states plus D.C.

This is not permission to indiscriminately scrape websites. Prefer official APIs, bulk downloads, XML/JSON feeds, legislative repositories, authenticated public-data services, and published archives. For every source, verify current terms, robots guidance, attribution, update cadence, version/history availability, and whether automated computational use is permitted. If permission is unclear, mark that jurisdiction withheld and document the contact/approval required; never silently treat an unavailable source as absence of law.

## Existing research architecture

- `packages/research/src/engine.ts` routes US case law to CourtListener, federal statutes to govinfo, codified federal regulations to eCFR, federal rules-as-made to the Federal Register, and state statutes/regulations to `providers/vaquill.ts`.
- `packages/research/src/verify.ts` independently verifies citations after synthesis. State citations currently resolve through the Vaquill path.
- The system enforces a closed evidence universe: synthesis may cite only retrieved source IDs; unsupported/fabricated citations and case-treatment claims are dropped.
- Retrieval distinguishes `empty` from `error`, `partial`, `not_connected`, and `not_licensed`. Preserve that invariant.
- Forum/legal-system routing already distinguishes federal and state matters and resolves New York, Texas, and Arizona court hierarchies.
- Survey evidence is cached for synthesis; a future shared authority index is planned so unchanged public authorities are never repeatedly fetched.
- CourtListener now has process-wide rolling-window pacing, but state-law ingestion must not consume CourtListener capacity.

## Infrastructure already chosen

- Self-hosted Coolify on an InterServer VPS.
- Next.js web service, separate worker process, and PostgreSQL.
- Cloudflare R2 is configured. Client-private uploads live under named client folders; public authority data must **not** go inside any client's folder.
- Use a shared public-law prefix such as `getech-legal/authority-index/us-state/<state>/<source>/...` for immutable raw snapshots.
- Keep secrets in environment variables; never print, commit, or copy `.env` contents.

## Required first phase

1. Produce an authoritative source matrix for New York, Texas, and Arizona covering:
   - constitution;
   - current codified statutes;
   - administrative code/regulations;
   - official register/rulemaking publications where needed to establish amendments and effective dates;
   - historical/version data availability;
   - source format, update mechanism, identifiers, terms and automation status.

2. Define a provider-neutral adapter contract that can:
   - enumerate/download official source artifacts;
   - detect changes using ETag, Last-Modified, hashes or source version identifiers;
   - normalize titles/codes/chapters/sections/subsections without losing the official text or hierarchy;
   - retain source URL, retrieval time, effective/as-of date, amendment history and raw-object key;
   - retry safely, rate-limit per source, resume interrupted jobs and record partial failures;
   - produce stable authority IDs and revision IDs.

3. Add a PostgreSQL authority-index schema, kept separate from client matters, for at least:
   - jurisdictions and official sources;
   - instruments/codes;
   - provisions and hierarchical paths;
   - immutable revisions and effective date ranges;
   - raw snapshot/object metadata and hashes;
   - citation aliases/canonical identities;
   - cross-references and amendment relationships;
   - crawl runs, checkpoints, failures and freshness;
   - full-text search fields/indexes.

4. Implement the first end-to-end adapter only after the source matrix identifies the safest official machine-readable source. Prefer a narrow, verifiable slice over pretending statewide completeness.

5. Add worker jobs for initial backfill and incremental refresh. Jobs must be idempotent, resumable, bounded and observable. Do not run a nationwide backfill during development or deployment without explicit approval.

6. Add a new state-law search/resolution provider backed by our index. It must return the existing `LegalSource` shape with official URLs and usable provision text.

7. Integrate using a feature flag. Keep Vaquill as a fallback until the new index passes parity tests; do not remove it prematurely. The engine must report which source answered and must never merge conflicting versions without exposing the conflict.

8. Replace/augment state-citation verification with deterministic lookup against canonical citation aliases and exact provision identities. A real but unretrieved provision must still be dropped under the closed-universe rule.

## Quality requirements

- No invented state-source URLs, identifiers, coverage claims or citation mappings.
- Prefer primary/official sources and cite every source/terms conclusion in the design note.
- Preserve section hierarchy, tables, notes, annotations and effective dates where the official source provides them; clearly label what is omitted.
- Separate current-law search from historical-law research. Never answer a historical question from only the current text.
- Include negative tests: fabricated provisions, wrong state, repealed/superseded text, missing subsection, partial crawl, stale index and source outage.
- Add parity scenarios for New York, Texas and Arizona that compare retrieved text and citation identity with the official page.
- Do not claim complete coverage until the coverage manifest proves it.
- Run typecheck, lint, production build and the complete research invariant suite. Treat live-source failures as observations, but never allow them to mask broken offline invariants.
- Apply migrations safely and provide rollback/operational notes. Do not deploy or launch a large crawl unless explicitly authorized.

## Deliverables

- Source/permission matrix and phased architecture decision.
- Schema migration and adapter interfaces.
- One narrow official-source adapter with fixtures and tests.
- Worker/checkpoint foundation.
- Index-backed search and citation-resolution path behind a feature flag.
- Coverage/freshness receipt surfaced to research runs.
- Clear list of states/sources still withheld or unsupported.

Start by inspecting the current Vaquill integration, licensing gates, state citation extraction/resolution, database migrations, worker, and R2 conventions. Then research the official New York, Texas and Arizona sources using current primary documentation. Present the source matrix and implementation plan before making consequential architecture choices.
