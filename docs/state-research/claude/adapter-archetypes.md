# Adapter archetypes — turning source specs into config instead of code

**Date:** 2026-08-05 · **Author:** source-research session · **For:** the ingestion session
**Purpose:** collapse ~300 bespoke ingesters (51 jurisdictions × 6 categories) into **five parameterised adapters**. After this, adding a state becomes a config row, not a script.

Every archetype below is derived from a source pattern **actually fetched and trap-tested** in this research, not invented. Examples cite real verified endpoints.

---

## Why this exists

Current state: one hand-written `.mjs` per state (`ingest-arizona-statutes.mjs`, `ingest-ohio-code.mjs`, …). Marginal cost per state is roughly constant and high, defects are per-script (the NC zero-padding bug, the missing rate pacing, the self-declared `cleared`), and a fix has to be applied N times.

With archetypes, each defect is fixed **once** in the shared adapter, and every new source inherits the fix.

---

## Shared contract — applies to ALL archetypes

Every adapter, regardless of archetype, must do these. Most current defects are failures of one of them.

```jsonc
{
  "source_id": "us-tx-ag-opinions",
  "jurisdiction": "us-tx",
  "corpus_type": "attorney-general-opinion",   // per migration 007
  "archetype": "numbered-sequence",
  "publisher": "Office of the Attorney General of Texas",
  "official_url": "https://www.texasattorneygeneral.gov/opinions",

  // --- GATE 1: REACHABLE (proven by fetch + trap test) ---
  "content_assertion": {                       // MANDATORY. HTTP 200 is not proof.
    "must_contain_any": ["Opinion No.", "KP-"],
    "min_bytes": 5000,
    "expected_content_type": "application/pdf",
    "magic_bytes": "%PDF"
  },
  "trap_test": {                               // recorded evidence, re-run on schedule
    "real": "…/opinion/2024/kp-0470.pdf",
    "fake": "…/opinion/2024/kp-9999.pdf",
    "verified_at": "2026-08-05"
  },

  // --- GATE 2: PERMITTED (independent of reachability) ---
  "permission": {
    "robots_url": "https://www.texasattorneygeneral.gov/robots.txt",
    "robots_posture": "named-agent-refusal",   // blanket-advisory | named-agent-refusal | permissive | active-challenge
    "owner_decision_ref": "eo-ag-specs.md#owner-override",
    "user_agent": "getech-legal/1.0 (public-law archive; contact net@aa.ag)",
    "never_impersonate": true                  // never send Googlebot/allow-listed identity
  },

  // --- pacing: per-host, honours published Crawl-delay ---
  "rate": { "concurrency": 1, "min_interval_ms": 40000 },

  // --- status hygiene ---
  "automation_status_on_insert": "candidate",  // NEVER self-declare 'cleared'
  "coverage_state": "SOURCE-VERIFIED"          // INGESTED | SOURCE-VERIFIED | SOURCE-CANDIDATE | BLOCKED | NONE-EXIST
}
```

**Four rules the shared layer enforces so no adapter can get them wrong:**
1. **Content assertion is mandatory.** A retrieved artifact must contain its own identifying marker. Texas proved a 200 + valid `ETag` + non-empty body can still be a JavaScript shell; Delaware proved the same shell can be path-specific on an otherwise-good host.
2. **Rate pacing is enforced centrally**, defaulting to the host's published `Crawl-delay` (AZ 120 s, NC 2 s, FL 10 s). No adapter opts out.
3. **Ingesters insert `candidate`, never `cleared`**, and never write `last_reviewed_at`. Promotion is a separate reviewed path.
4. **`REACHABLE` and `PERMITTED` are separate fields.** One can never imply the other.

---

## Archetype 1 — `numbered-sequence`

**Shape:** documents addressed by a dense integer (optionally within a year/administration partition). The most common and cheapest archetype.

```jsonc
{
  "archetype": "numbered-sequence",
  "url_template": "https://www.texasattorneygeneral.gov/sites/default/files/opinion-files/opinion/{year}/kp-{n:04d}.pdf",
  "partitions": { "year": { "from": 2015, "to": "current" } },
  "sequence": { "start": 1, "step": 1, "pad": 4 },
  "stop_condition": { "consecutive_misses": 5 },
  "stable_id": "kp-{n:04d}"
}
```

**Enumeration:** increment `n` until `consecutive_misses` 404s. **Never guess an upper bound.**
**Completeness proof:** the retrieved set must be contiguous `1..max` within each partition. A missing integer is a *retrieval failure to investigate*, never a silent skip — this is the archetype's key virtue.
**Padding is a per-source parameter, not a convention** — NC uses **unpadded** `Chapter_1.pdf` (`Chapter_01.pdf` 404s, the live defect), TX AG uses 4-digit `kp-0470`. Getting this wrong fetches nothing while reporting success.

**Verified instances:** TX AG opinions (`kp-{n:04d}`, year-partitioned) · DE executive orders (`/executive-orders/executive-order-{n}/`) · FL session laws (`laws.flrules.org/{year}/{n}`) · NC statutes (`Chapter_{n}.pdf`, **unpadded**) · WY statutes (`title{n:02d}.pdf`).

---

## Archetype 2 — `nested-numeric-template`

**Shape:** a two-or-three level numeric grid (title × chapter × section), each level enumerated from an index.

```jsonc
{
  "archetype": "nested-numeric-template",
  "url_template": "https://www.scstatehouse.gov/code/t{title:02d}c{chapter:03d}.php",
  "levels": [
    { "name": "title",   "source": "index", "index_url": "https://www.scstatehouse.gov/code/statmast.php",
      "extract": "href~/code/t(\\d+)c" },
    { "name": "chapter", "source": "enumerate", "stop_condition": { "consecutive_misses": 3 } }
  ],
  "stable_id": "t{title}c{chapter}"
}
```

**Completeness proof (non-circular):** enumerate level 1 from the publisher's **index**, then assert every enumerated title resolves *and* that each title's chapters are contiguous. The index is the independent oracle — do **not** derive the expected set from the same walk that fetches it.

**Verified instances:** SC statutes (`t{t:02d}c{c:03d}.php`) · NV statutes (`NRS-{chap:03d}.html`) · OR statutes (`ors{chap:03d}.html`) · WV statutes (`{chap}-{art}-{sec}/`) · MI statutes (`MCL?objectName=mcl-{chap}-{sec}`) · RI statutes (`TITLE{n}/{chap}/INDEX.HTM`) · IA regulations (`iac/chapter/{agency:02d}/{chap}.pdf`).

---

## Archetype 3 — `bulk-archive`

**Shape:** the publisher ships the whole corpus as one artifact. Cheapest per byte, highest value.

```jsonc
{
  "archetype": "bulk-archive",
  "artifact_url": "https://downloads.leginfo.legislature.ca.gov/pubinfo_{session}.zip",
  "incrementals": ["pubinfo_{Day}.zip"],
  "unpack": "zip",
  "manifest_within": ["CODES_TBL.dat", "LAW_SECTION_TBL.dat", "LAW_TOC_TBL.dat"],
  "conditional_fetch": { "use": "Last-Modified", "header": "If-Modified-Since" },
  "size_hint_bytes": 1130087347
}
```

**Completeness proof:** reconcile the archive's **own internal manifest/TOC** against extracted rows — e.g. every `LAW_TOC_SECTIONS_TBL` entry resolves to a `LAW_SECTION_TBL` row plus its `.lob` blob.
**Memory warning:** CA is 1.13 GB compressed and the worker container is capped at 1.5 GB. **Stream to disk and unpack from disk — never buffer in memory.** This is a real OOM risk today.
**Known trap:** CA's `pubinfo_daily_*.zip` explicitly **excludes** the Code tables — statute text comes only from `pubinfo_{session}.zip` + weekday incrementals.

**Verified instances:** CA statutes/constitution (`pubinfo.zip`) · WA RCW certified 2026 snapshot (100 title PDFs) · WA WAC current (228) · TX session laws (anonymous FTP tree, `history.log` change feed) · DE code (32 title PDFs).

---

## Archetype 4 — `index-scrape`

**Shape:** no derivable URL pattern; documents are discovered by crawling an index. **This is where almost all regulations land**, and it is the most expensive archetype — budget accordingly.

```jsonc
{
  "archetype": "index-scrape",
  "seed_urls": ["https://archive.regulations.delaware.gov/AdminCode/"],
  "host_allowlist": ["archive.regulations.delaware.gov"],
  "path_prefix": "/AdminCode/title",
  "link_extract": "a[href$='.pdf']",
  "follow_pattern": "^/AdminCode/",
  "exclude_urls": ["/Gateway/View_notice.asp?id=14606665"],   // robots-excluded individual docs
  "max_depth": 4,
  "stable_id_from": "path"
}
```

**Completeness proof:** crawl-to-exhaustion (frontier empty) **plus** an independent count check where the publisher offers one (a "N rules" total, an issue count, months-elapsed). Crawl exhaustion alone is circular — it only proves you followed every link you found.
**Two hard-won cautions:**
- **Prefer the publisher's API index over a static archive tree.** Delaware's archive tree is stale at June 2025; the API host carries the current 350 issues. An archive-only crawl clears a naive `≥300` gate while silently missing 14 issues.
- **Respect robots-excluded individual documents** — some hosts (FL `flrules.org`) disallow *specific* notice URLs while permitting the corpus. Hard-exclude those.

**Verified instances:** DE admin code (1,161 artifacts) · FL admin code (FAC browse) · OR regulations (`displayChapterRules.action?selectedChapter={n}`) · IL court rules (`/cms/rules/index/{title}`) · most state regulations.

---

## Archetype 5 — `api-paginated`

**Shape:** the publisher exposes JSON/XML. Cleanest and most reliable when it exists.

```jsonc
{
  "archetype": "api-paginated",
  "index_endpoint": "https://regulations.delaware.gov/api/register/monthlyRegister",
  "document_endpoint": "https://regulations.delaware.gov/api/register/{relativeUrlPath}/{pdfFileId}",
  "pagination": { "style": "cursor|page|none", "page_param": "page", "size_param": "limit" },
  "auth": { "required": false, "api_key_env": null },
  "follow_redirects": true,          // VA: law.lis.virginia.gov/api 301s — must follow (live defect)
  "response_type_check": "application/pdf"
}
```

**Completeness proof:** the API's own index *is* the oracle — assert `retrieved == index_count`, then sanity-check that count against an external derivation (DE register: 350 = months elapsed Jul 1997 → Aug 2026).
**Two live cautions:** verify the download endpoint returns what you expect (**DE `/preview` returns a PNG page image, not the PDF**); and follow redirects (**VA `/api` 301s**, a current defect).

**Verified instances:** NY OpenLeg (137 law volumes) · DE register API (350 issues, parity-clean) · VA regulations API.

---

## Coverage: which archetype covers what

| Archetype | Est. share of the 306 state-category slots | Cost per new source |
|---|---|---|
| `numbered-sequence` | ~25% | **minutes** (config only) |
| `nested-numeric-template` | ~25% | minutes–hours (index selector) |
| `bulk-archive` | ~10% | hours (unpack + manifest logic) |
| `index-scrape` | ~30% | **hours–days** (bespoke selectors) |
| `api-paginated` | ~10% | hours (endpoint discovery) |

**Roughly 60% of remaining sources fall into the two cheapest archetypes.** That is where the acceleration comes from: EO and AG opinions are overwhelmingly `numbered-sequence`, which is why mapping them next compounds with this refactor.

---

## Suggested build order

1. Implement `numbered-sequence` + the **shared contract** (content assertion, pacing, `candidate` status). Backfill TX AG, DE EO, FL session laws, NC statutes, WY statutes.
2. Implement `nested-numeric-template`. Backfill the 6 verified statute grids (SC, NV, OR, WV, MI, RI).
3. Implement `api-paginated`. Fixes the VA redirect defect on the way through.
4. Implement `bulk-archive` with **streaming unpack**. CA is the prize and the OOM risk.
5. Implement `index-scrape` last — most expensive, mostly regulations.

Migrating the six existing bespoke ingesters onto the shared contract also fixes the NC padding bug, the Arizona rate breach, and the self-declared `cleared` in one pass rather than six.

---

# CONTRACT AMENDMENTS — 2026-08-05 (from the ingestion session's live build)

## A. Archetype 1 ordering rule — INDEX FIRST, enumeration only as fallback

My original archetype-1 text said "enumerate until consecutive 404s." **That was wrong and self-contradictory** against the rule recorded one section earlier ("a 404 during bulk fetch is not evidence of absence until the URL convention has been independently confirmed"). Blind enumeration *uses a 404 as its stop condition* — i.e. it treats 404 as evidence of absence, which is exactly the failure that filename-case variance produces: a wrong-case probe 404s and the enumerator silently truncates the rest of the partition.

**Correct ordering, now enforced in the runner:**

1. **Authoritative inventory from the publisher's own index.** Never index-free enumeration where an index exists.
2. **Then** per-partition casing/path probing against that inventory.
3. **Then** anything the index lists but that no variant resolved → recorded as an **anomaly**, never as a boundary and never silently dropped.

With an index, a 404 becomes an anomaly to investigate. Without one, a 404 is load-bearing — and that is a materially weaker corpus.

**The concrete case:** Texas AG per-attorney-general pages (`/opinions/<attorney-general>`) carry the **full** opinion list in raw HTML as `<option>` elements inside per-year `<select name="opinion_selectYYYY">` blocks — plain requests, no JS. That is how the 18,837-opinion inventory across 16 AGs was derived, with a real completeness derivation (12 of 15 series contiguous, 13 gaps in 18,850, zero duplicates). Only the *landing* page's table is JS-rendered.

> **Why I missed it, worth recording:** I grepped for `href`/PDF patterns. The opinions live in **option labels**, not links — so my selector could not see them, and I wrongly concluded the index was JS-rendered. Same error class as the keyword-filtered `robots.txt` read, one level down: *the shape of the query determined the answer.*

## B. Stable-id collision is a FIRST-CLASS FAILURE

`ON CONFLICT DO NOTHING` silently swallows a colliding artifact, so **a corpus can look complete while documents are missing.** This bit the live build twice in one hour:

- **DE AG opinions** — 8 collisions of same-number-same-date, requiring a permalink hash in the stable id.
- **DE executive orders** — two *distinct* orders both filed as `EO0016` by the publisher, while `/executive-order-17/` 404s. **The publisher's own numbering is in conflict.**

**Contract requirement:** assert **uniqueness of stable ids BEFORE ingest**. A collision fails the run loudly. A **publisher numbering conflict is an anomaly to record, not a number to assert** — which also means a contiguous-sequence completeness proof must tolerate, and surface, publisher misnumbering rather than treating it as our own retrieval gap.

Implemented in `scripts/claude/archetype-runner.mjs`: an in-run `stable_id → url` map, collisions logged and non-zero exit, anomalies recorded separately from artifacts, and both surfaced in the run summary alongside `inventory_source` so it is visible whether a run was index-derived or enumerated.

## C. Reference implementation
Archetype 1 has a live reference on the VPS — `scripts/build-texas-ag-manifest.py` — already implementing mandatory content assertion (verifies content-type is PDF, not merely HTTP 200) and resume-from-own-output checkpointing. Lift its shape rather than reinventing.
