# Deferred plan: authority index and evidence reuse

Status: **deferred until the current US research-quality task is committed or otherwise closed**.

## Objective

Stop paying the network, latency, and provider-rate-limit cost of retrieving the same legal authority repeatedly, while preserving the product's core guarantees:

- a cached record is not automatically authority for a new issue;
- every cited proposition must remain grounded in text actually held by the run;
- jurisdiction, court hierarchy, precedential status, effective date, and territorial extent remain explicit;
- stale legislation and superseded or negatively treated cases cannot silently masquerade as current law;
- provider licences control whether material may be stored, processed, displayed, or reused;
- matter facts, user questions, and generated analysis are never placed in the shared authority index.

## Product distinction

Build two separate layers:

1. **Authority library** — durable, matter-independent copies of statutes, regulations, judgments, metadata, and bounded text chunks.
2. **Run evidence set** — the closed universe selected from the library and/or live providers for one confirmed issue plan.

The authority library improves recall and cost. It must never bypass the run evidence set or closed-universe verifier.

## Canonical authority identity

Each authority needs a stable canonical key independent of provider spelling:

- US case: CourtListener cluster ID, with reporter and neutral citations as aliases.
- US Code: edition or currency date + title + section.
- CFR: edition or current-as-of date + title + part/section.
- State legislation: state + code/instrument + provision + version/effective interval.
- UK legislation: legislation.gov.uk document URI + provision + version date.
- UK/EU/Canadian cases and instruments: official URI, neutral citation, ECLI, CELEX, or repository-native stable ID.

Maintain an alias table so `11 USC 365`, `11 U.S.C. § 365`, and the govinfo package/granule resolve to one authority version rather than three records.

Never merge two authorities solely because titles or party names are similar.

## Proposed data model

### `authorities`

- `authority_id` — internal immutable UUID.
- `canonical_key` — unique provider-independent identity.
- `authority_type` — case, statute, regulation, rule, treaty, guidance.
- `jurisdiction` and `legal_system`.
- `title`, canonical citation, court, decision date.
- `precedential_status` and its source.
- `official_url`, source provider, provider record ID.
- `valid_from`, `valid_to`, `as_of_date` where applicable.
- `content_hash`, `metadata_hash`.
- `first_seen_at`, `last_checked_at`, `last_changed_at`.
- `storage_permission` and `reuse_permission` derived from the licensing register.
- `superseded_by_authority_id` only when established by authoritative metadata.

### `authority_aliases`

- normalized citation or provider identifier.
- `authority_id`.
- alias type and source.
- unique constraint on alias type + normalized value.

### `authority_documents`

- `authority_id`, version identifier, raw-source hash.
- bounded normalized text or encrypted object-store pointer.
- extraction method and timestamp.
- licence/retention class.
- never store a provider response when its terms permit transient processing only.

### `authority_chunks`

- stable chunk ID derived from authority version + position + text hash.
- section/paragraph/page/heading coordinates where available.
- chunk text.
- lexical search vector and embedding, if licensed.
- no generated legal proposition in this table.

### `authority_relations`

Start with relationships that can be proved mechanically:

- cites / cited-by;
- amends / amended-by;
- repeals / repealed-by;
- replaces / replaced-by;
- same-authority-new-version;
- appeal-from / appeal-to, where official metadata supplies it.

Each edge records source, target, relation, provenance, observed date, and supporting span or official metadata field.

Do not initially store `overrules`, `limits`, `distinguishes`, or `follows` from model inference. Those treatment edges require a separate verified citator phase with target identity, quoted support, classifier confidence, and lawyer-visible provenance.

### `run_authorities`

- research run ID.
- authority/version ID.
- issue IDs the authority was selected for.
- selected chunk IDs.
- retrieval source: cache hit, revalidated cache hit, or live fetch.
- selection score and authority weight at the time of the run.

This table freezes the exact evidence universe used by a memo even when the library later refreshes.

## Retrieval flow

1. Confirm jurisdiction, governing system, forum, issues, and named authorities.
2. Resolve named citations against aliases locally.
3. Search the local index issue by issue.
4. Apply licence, legal-system, effective-date, and authority-type filters.
5. Measure per-issue local coverage using the same substantive-text standard as live evidence.
6. Revalidate high-risk or stale candidates before use.
7. Search live providers only for uncovered issues, missing controlling levels, stale material, or explicit current-law requests.
8. Deduplicate live results into canonical authority/version records where storage is permitted.
9. Build a fresh run evidence set from selected chunks.
10. Synthesize and verify exactly as today; the model still sees only the run evidence set.

## Freshness policy

Use authority-specific revalidation rather than one global TTL:

- Current statutes/regulations: short TTL and revalidate on every paid brief when the provider exposes currency/version metadata.
- Final historical versions: long TTL after hash stability is established.
- Cases: opinion text can be long-lived; precedential status, subsequent history, and treatment metadata need separate refresh schedules.
- Newly decided or frequently changing authorities: short TTL.
- Named authority supplied by a lawyer: revalidate unless the run explicitly requests a historical as-of date already held.
- Any hash or version change creates a new immutable authority version; never rewrite the evidence behind an old memo.

If revalidation fails, report `stale-unverified`; do not silently call the cached copy current.

## Search design

Use hybrid retrieval over licensed local content:

- exact citation and alias lookup first;
- court/jurisdiction/effective-date filters before ranking;
- lexical full-text and phrase search for legal terms of art;
- embeddings only as a recall supplement, never the sole coverage signal;
- forum hierarchy and precedential status in ranking;
- one-source-per-issue reservation before global ranking;
- diversity controls so ten near-duplicate cases do not crowd out the governing statute or adverse authority.

Store embeddings by model/version so an embedding migration is repeatable and does not mutate authority identity.

## Treatment and interrelationship phase

After the basic index is stable, add a distinct citator pipeline:

1. Ingest mechanically proven citation edges.
2. Fetch the citing opinion text under the provider budget/licence.
3. Locate the citation context and resolve the cited target exactly.
4. Classify treatment using a constrained schema: followed, applied, distinguished, questioned, limited, overruled, abrogated, superseded, neutral citation, or cannot determine.
5. Require an exact supporting span and source/target IDs.
6. Reject negation, party argument, dissent-only treatment, quotations of another court, and treatment of a different authority.
7. Use court hierarchy and decision date to decide legal effect; a lower court cannot overrule a higher court.
8. Keep model classifications provisional until deterministic checks pass; expose provenance to the lawyer.

Until this phase exists, continue the current rule: describe tension and distinctions from retrieved text, but do not claim comprehensive good-law status.

## Licensing and privacy gate

Before indexing any provider, extend the licensing register with four independent permissions:

- may search computationally;
- may temporarily process full text;
- may durably store full text or embeddings;
- may reuse stored material across customers/matters.

Metadata-only indexing is not a substitute when full-text storage is prohibited. In that case store only permitted identifiers/hashes and re-fetch text for each authorized run.

The shared index contains public authority only. Matter questions, party names, uploaded documents, prompts, findings, and memo text remain outside it.

## Failure honesty and observability

Every run should report:

- local authority hits and live-provider hits;
- revalidated, stale, changed, and failed-revalidation counts;
- per-issue cache coverage before live search;
- provider calls avoided and calls issued;
- authority versions used;
- material dropped for licence, legal-system, date, or insufficient text;
- whether case-treatment data was unavailable, partial, or verified.

A cache miss is not a provider failure. A stale authority is not current authority. A changed authority is not silently overwritten.

## Delivery sequence

### Phase 0 — decisions and licence audit

- Confirm durable-storage/reuse rights per provider.
- Choose database and object-store boundaries.
- Freeze canonical-key and immutable-version rules.
- Decide retention, encryption, backup, deletion, and regional-hosting requirements.

### Phase 1 — exact authority cache

- Cache directly resolved named statutes and fetched opinions by canonical key.
- Add aliases, hashes, versions, TTLs, and single-flight request coalescing.
- Keep retrieval behavior otherwise unchanged.

Success: repeated retrieval of the same exact authority avoids a provider call after valid revalidation.

### Phase 2 — searchable local authority library

- Chunk licensed full text.
- Add filtered lexical search and optional embeddings.
- Run local search first and live gap-filling second.
- Preserve per-run immutable evidence snapshots.

Success: repeated matters in tested practice areas materially reduce live calls without lowering issue coverage or authority quality.

### Phase 3 — freshness and versioning

- Provider-specific revalidation workers.
- Statute/regulation version history.
- Change detection and memo-impact alerts.

Success: a source change never mutates an old memo's evidence and is visible before current-law synthesis.

### Phase 4 — authority graph and verified treatment

- Citation edges first.
- Treatment classification with spans and hierarchy validation second.
- Lawyer-visible subsequent-history/treatment display.

Success: every treatment label has source, target, supporting text, classifier version, and deterministic validation result.

## Acceptance tests

1. Two concurrent runs requesting the same missing authority cause one upstream fetch, not two.
2. A valid cache hit returns the identical canonical authority/version and substantive text without a search call.
3. A cached authority responsive to issue A does not manufacture coverage for unrelated issue B.
4. A state case cannot enter a federal-only evidence set, and vice versa.
5. A changed statute creates a new version and leaves the old run reproducible.
6. A stale authority whose revalidation failed is labeled and cannot silently satisfy a current-law release gate.
7. A provider without durable-storage rights never leaves full text or embeddings in the index.
8. Exact citations resolve locally across typography variants.
9. Local-index failure degrades to live retrieval without claiming the authority does not exist.
10. Treatment claims fail on `declined to overrule`, party argument, dissent, quotation, wrong target, and lower-court purported overruling.
11. Texas and Arizona strict scenarios retain complete coverage and substantive CourtListener case evidence with fewer live calls on warm runs.
12. An old memo can reconstruct the exact authority versions and chunks originally used.

## Decisions still required before implementation

- Which connected providers permit durable cross-matter storage and embeddings?
- Is the first deployment single-tenant or a shared public-authority corpus?
- Which database/search stack should own lexical, vector, and relation queries?
- What freshness SLA is promised for current statutes and regulations?
- Does a paid brief require live revalidation even when the TTL has not expired?
- Who may approve a provisional treatment edge as lawyer-verified?

## Explicit non-goal for the current task

Do not implement this index as part of the present US-quality change. Finish, review, and commit the current diff independently. Start this plan only as the next authorized task.
