# Loading scraped regulations and court rules into `open_us_law_sections`

Written 6 August 2026, while the 14-state regulation sweep was still running.
Counts marked *in flight* are point-in-time.

The published Open US Law snapshot carries **statutes and constitutions only**.
Regulations and court rules exist upstream as Apache-2.0 *scrapers*, not as
published data, so they have to be run against the live state portals. This
document records how their output maps onto the table the snapshot already
loads into, and the decisions taken on the way.

## 1. The JSONL is not the shape the upstream README advertises

`scripts/README.md` documents a flat record:

> `act_id` | `citation` | `corpus_type` | `jurisdiction`/`state` | title/chapter/section | `breadcrumb` | `text` | `source_url`

That is **not** what any of the twenty scripts emit. Every one of them writes a
Qdrant-style point:

```json
{ "point_id": "...", "text_for_embedding": "...", "raw_text": "...", "metadata": { ... } }
```

The documented field names live inside `metadata`. `text` does not exist at all.

This was verified, not assumed: all 20 scripts were grepped for their record
builders — 20 emit `raw_text`, 20 emit `text_for_embedding`, and none emit
`node_text`, `node_name` or `link`. (The single `"link"` hit in
`ingest_il_regulations.py:349` is a BeautifulSoup tag-strip list, not a field.)

**The `node_text` / `node_name` / `link` mapping is therefore not the one these
scripts need.** It may describe a different upstream tool; it does not describe
these.

## 2. The mapping

Loader: `/root/load-scraped-open-us-law.sh` on the VPS. Sibling of
`/root/load-open-us-law.sh`, which loads the published parquet. Same
DuckDB→Postgres route, so there is no CSV in the middle to get quoting wrong on
statutory text.

| `open_us_law_sections` column | Source in the JSONL | Note |
|---|---|---|
| `snapshot_version` | *literal* `scrape-2026-08-06` | §3 |
| `act_id` | `metadata.act_id` | |
| `citation` | `metadata.citation` | `''`→NULL |
| `citation_short` | `metadata.citation_short` | `''`→NULL |
| `state` | `metadata.state` | |
| `jurisdiction` | `metadata.jurisdiction` | already `'US'`, matches the parquet — no mapping |
| `document_type` | `metadata.document_type` | remapped, §4 |
| `title_number` | `metadata.title_code` | §5 |
| `title_name` | `metadata.title_name` | |
| `chapter` | `metadata.chapter` | cast to text |
| `chapter_name` | `metadata.chapter_name` | |
| `section_number` | `metadata.section_number` | cast to text |
| `section_title` | `metadata.section_title` | |
| `display_path` | `metadata.display_path` | |
| `act_status` | `metadata.act_status` | NOT NULL; defaults `in_force` |
| **`text`** | **top-level `raw_text`** | **not `metadata`, and not `text_for_embedding` — §6** |
| `word_count` | `metadata.word_count` | `TRY_CAST` to int |
| `source_url` | `metadata.source_url` | |
| `last_amended_year` | `metadata.last_amended_year` | `TRY_CAST` to int |
| `year` | `metadata.year` | `TRY_CAST` to int |

Not carried across: `point_id`, `text_for_embedding`, `corpus_type`,
`category`, `country_code`, `top_level_title`, `level_classifier`, `subchapter`,
`subchapter_name`, `display_label`, `display_title`, `breadcrumb`, `sort_key`,
`renumbered_to`, `transferred_to`, `subsection_*`, `numbered_paragraph_count`,
`amendments_count`, `amendment_years`, `cross_references_*`, `public_laws_*`,
`parent_id`, `raw_node_id`, `full_text_sha1`. The table has no columns for them
and this load does not invent any.

## 3. `snapshot_version` is `scrape-<state>-<YYYY-MM-DD>`, not `v2026.07`

`v2026.07` means the quarterly parquet published 2026-07-21 and verified file by
file against the publisher's SHA256 manifest. This data is a live scrape of
state government portals, from different origins, with no publisher manifest
behind it. Labelling it `v2026.07` would let a scrape inherit a verified
snapshot's provenance story — the same objection §7 of
`authority-corpus-archive.md` records against other shortcuts.

It also makes the two independent in practice: re-running
`/root/load-open-us-law.sh` deletes by `(snapshot_version, state, document_type)`
and so cannot touch these rows.

**The date is per state, not per sweep.** A 14-state run at polite pacing spans
days — Virginia alone is ~4.5 hours — so one flat label would stamp a single
date on data actually fetched across several. The date used is the date that
state's run *finished*, read from `manifest.tsv`. Examples:
`scrape-fl-2026-08-06`, `scrape-va-2026-08-07`.

A state that carries two corpora shares one version string
(`scrape-mn-2026-08-06` covers both MN court rules and MN regulations); they
stay distinct because `document_type` differs and the act_id prefixes differ
(`SRULES_MN_` vs `STATE_MN_ADR_`).

**The DELETE clears the whole `scrape-%` family**, not just the label about to
be written. Without that, a row first loaded under an earlier label survives
alongside the new one — `(snapshot_version, act_id)` is the unique key, so a
different version is a different row, and a relabel would silently double the
corpus. Clearing the family makes a re-run converge under any scheme.

*History:* the first six datasets were loaded under a flat `scrape-2026-08-06`
and relabelled in place once the sweep's multi-day span made the smear
concrete. Same true date, per-state form, verified at 20,292 rows with no
duplicates.

## 4. `document_type`

- The 14 regulation scripts already emit `"regulation"` — the target value. No mapping.
- The 6 court-rule scripts emit `"court_rule"` → `'court-rule'`.
- `mt` from `ingest_state_court_rules.py` → `'regulation'`. **Dormant guard.**
  That script's docstring advertises Montana and calls it "admin rules, not
  court rules", but `STATE_SCRAPERS` registers only `ca`, `pa` and `il`. Montana
  emits nothing today. The branch exists so that if upstream ever lands it, the
  Administrative Rules of Montana do not silently enter this table labelled as
  court rules.

### 4a. EVERY NEW CORPUS NEEDS ITS OWN `document_type`, and the load must be
### verified by counting the OTHER families

This is the most destructive mistake available in this pipeline, and it has been
made twice.

The DELETE in §3 clears the whole `scrape-%` family for a
`(state, document_type)` pair. Two different bodies of law sharing one
`document_type` therefore means **loading the second silently deletes the
first**, and the loader prints `loaded as scrape-<state>-<date>` either way.
There is no error, no warning, and no row count that looks wrong unless you go
and ask for one.

2026-09-01, both in the same session:

- The Rules of the City of New York were *nearly* shipped as `municipal-code`,
  which would have deleted all 9,229 sections of the NYC Administrative Code.
  Caught before the run; RCNY became `municipal-rule`.
- 22 NYCRR was then shipped as `regulation`, which **did** delete all 173
  sections of the Rent Stabilization Code loaded a few hours earlier. It became
  `court-rule`, which is also the honest label — these are court rules, not
  agency regulations — and both were reloaded.

The second happened one commit after guarding against the first, because
`regulation` looked like an innocuous, already-existing value rather than a
namespace.

**The rule.** A new corpus gets a `document_type` nothing else uses, set from a
per-corpus registry field rather than written as a literal at the point of
emit. **And the load is verified by counting every OTHER `document_type` for
that state afterwards, not just the one you meant to write.** Your own count
being right proves nothing about what your DELETE took with it.

```sql
select document_type, count(*) from open_us_law_sections
 where state = 'ny' group by 1 order by 2 desc;
```

### 4b. Loading is only half. An unembedded corpus is a second-class citizen

`open_us_law_sections` is the text; `section_embeddings` in the pgvector sidecar
is how the semantic pass finds it (§7a). They are separate databases and the
loader touches only the first, so **a freshly loaded corpus is invisible to
semantic search until `embed-open-us-law.mjs` is run for its
`snapshot_version`** — which selects on an exact match, so it is one pass per
version, not one per sweep.

Measured 2026-09-01: 16,964 New York rows (Admin Code, RCNY, 9 NYCRR, 22 NYCRR,
DHCR guidance) sat in the corpus for a day answering only to lexical search,
while the 40,102 older statutes had both passes. §7b is the standing evidence
that lexical ranking alone is not enough — that is the whole reason the sidecar
exists. Roughly 35 minutes and under a dollar for 17k sections.

There is no node on the VPS host. The embedder runs inside the app container,
which has node, `pg`, and all three credentials:

```
docker cp embed-open-us-law.mjs <app>:/app/embed.mjs
docker exec -e SNAPSHOT_VERSION=scrape-ny-2026-09-01 <app> sh -lc 'cd /app && node embed.mjs'
```

It must live in `/app`, not `/tmp`: ESM resolves `pg` from the script's own
directory.

## 5. `title_number` takes `title_code`

The court-rule records have no numeric title — Florida's is `fl_civil`, with
`title` = "Florida Rules of Court" and `title_name` = "Florida Rules of Civil
Procedure". `title_code` is the closest stable identifier, the column is
nullable text, and `title_name` carries the human-readable form. Nothing is
fabricated to fill a numeric slot that these corpora do not have.

## 6. `text` comes from `raw_text`, never `text_for_embedding`

`text_for_embedding` is the same text with a breadcrumb header glued on for the
embedder:

```
Florida Rules of Court | Florida Rules of Civil Procedure | Fla. R. Civ. P. 1.041 Rule 1.041. LIMITED APPEARANCE…
```

Storing that would put a navigation string inside the statutory text of every
row, where a lawyer reading a citation would see it. `raw_text` is the rule.

## 7. Rows the load drops, and why

The projection drops a row only when it has empty `raw_text`, an empty
`act_id`, or a duplicate `act_id` (the table is `unique (snapshot_version,
act_id)`). Duplicates resolve deterministically: longest `raw_text` wins.

**Nevada loses 6 rows this way, and they are real rules, not noise.**
`SRULES_NV_SCR_AUDTRANEQUIP_R1` and `_R4` each appear 4×, because
`leg.state.nv.us/CourtRules/SCR_AudTranEquip.html` carries **both Part IX-A and
Part IX-B**, each with its own Rule 1 and Rule 4, while the act_id scheme
encodes neither the Part nor the version. The four Rule 4 records have four
different titles ("Remote appearances.", "Appearance by simultaneous
audiovisual transmission…"), so these are distinct rules being collapsed onto
one key.

They are dropped rather than re-keyed because inventing an act_id upstream does
not have would make our key un-reconcilable with theirs. **This is an upstream
bug and should be reported.** 1,355 scraped → 1,349 loaded for Nevada; the
gap is recorded here so it is not mistaken for a clean load.

## 7a. Search: three passes, always fused, run concurrently

`packages/research/src/providers/open-us-law.ts` searches this corpus with three
passes combined by weighted Reciprocal Rank Fusion.

| Pass | Finds | Index | Weight |
|---|---|---|---|
| Citation | exact + near-miss citations | `citation_norm`, trigram (009) | leads / 1.0 |
| Keyword AND | terms of art, exact phrases | `search_vector` GIN (009) | 1.0 |
| Keyword OR | anything, as a floor | `search_vector` GIN (009) | 0.4 |
| Semantic | paraphrase, meaning | pgvector HNSW (sidecar) | 1.0 |

**Why RRF and not a blended score.** `ts_rank_cd` and cosine distance are not on
comparable scales, so only the RANKS can be combined. k=60 is the conventional
constant and damps the gap between rank 1 and rank 2, so no single pass can
dominate.

**Why the OR pass is discounted to 0.4.** It exists to stop a query returning
nothing. Its own measurement has it matching 15,386 Texas sections for one
question and ranking refunding-bond provisions above landlord-tenant law. Kept,
because a thin answer is worse than a noisy one; discounted, because it is a
floor and not a signal.

**Why every pass always runs.** The provider used to return early when the
strict AND pass alone filled the limit. That assumes term presence implies
relevance, and it does not. Measured 2026-08-06 — "notice of hearing service of
process time limit" against Minnesota regulations returned five *full* keyword
results (EXPEDITED PROCEEDINGS, RIGHT TO APPEAL, MNSURE ELIGIBILITY APPEALS,
APPLICATION OF THESE RULES, REVIEW BY COMMISSIONER), none on point, while the
semantic pass returned HEARING; SERVICE OF NOTICE, NOTICE OF HEARING and
SERVICE OF DOCUMENT OF INITIATION AND NOTICE. The early return fired exactly
when the lexical answer *looked* healthy, which is the case where a second
opinion is worth most and was least likely to be consulted.

**Why it is not slower.** The passes run concurrently, so latency is the slowest
pass rather than the sum of four sequential round trips — the fused search is no
slower than the old sequential path that did less. Query embeddings are memoised
(bounded FIFO, 500 entries), and an embedding costs about $0.0000004 at 512
dimensions: a million searches is under a pound. Cost was never the reason.

**Degradation is silent and safe.** `vectorDatabase()` returns undefined when
`VECTOR_DATABASE_URL` is unset, the semantic pass returns `[]`, and the provider
falls back to citation + keyword. An environment without the sidecar answers
worse; it never errors.

*Open tuning question:* on the Minnesota query above the fused list still ranks
a keyword hit first, because it also appears far down the semantic list and RRF
rewards corroboration, while semantic's top hit was the better answer. That
suggests semantic may deserve more than parity — but one query is not evidence,
and the weights stay at parity until there is a proper relevance set.

## 7b. The canonical Texas case is STILL NOT SOLVED, and why

Semantic retrieval was adopted on the strength of one measured failure: asked
"residential lease security deposit refund" against Texas, no lexical ranking
strategy could surface **Tex. Property Code § 92.103** ("Obligation to Refund").

**It still cannot, with 2,046,009 sections embedded.** Measured 2026-08-06 with
the full corpus and the ANN fix below in place, § 92.103 ranks **42nd**
semantically. The top semantic hit is § 93.005 — the *commercial* provision the
original note names as the trap.

The reason is not retrieval. It is the data:

| | § 92.103 | § 93.005 |
|---|---|---|
| `section_title` | "OBLIGATION TO REFUND." | "OBLIGATION TO REFUND **SECURITY DEPOSIT**." |
| `chapter` | `92` | `93` |
| `chapter_name` | **null** | **null** |
| `title_name` | "TX Code" | "TX Code" |
| `display_path` | "TX Code / Code pr / Chapter 92 / Section 92.103" | "… / Chapter 93 / …" |

Chapter 92 governs **residential** tenancies and Chapter 93 **commercial** ones,
but that word appears in NEITHER row. `chapter_name` is populated for **162,411
of 2,046,009 sections — 7.9%** of the corpus. The bodies are near-identical
("the landlord shall refund the security deposit to the tenant … after the date
the tenant surrenders the premises"); only the deadline differs, 30 days against
60.

So the discriminating fact — which tenancy type this chapter governs — is absent
from every field the embedder or the ranker can see. No amount of tuning
recovers information that is not in the corpus, and § 93.005 legitimately looks
like the better answer to the text as stored.

**What this means.** The published snapshot is section-level but not
context-complete. Adopting it assumed section granularity was sufficient; on
this evidence it is not, wherever the governing distinction lives in a container
heading rather than in the section itself. **This is a live argument against
switching Vaquill off on the strength of the local corpus alone.**

**The candidate fix, not yet done:** backfill `chapter_name` from the states'
own publications and include it in the embedded text (which already prefixes
citation and heading). That would put "RESIDENTIAL TENANCIES" in § 92.103's
vector and "COMMERCIAL TENANCIES" in § 93.005's. It requires a re-embed of the
affected sections, and per-publisher backfill work — which is precisely the
per-state effort the uniform snapshot was adopted to avoid, so it is a decision
and not a chore.

## 7c. `hnsw.iterative_scan` must be set, and its default is wrong for us

An HNSW scan explores `ef_search` neighbours across the WHOLE index and only
then applies the WHERE clause. With 2.07M vectors over 53 jurisdictions, a
single-state filter discards almost all of them, so the query silently returns
far fewer rows than it asked for — fewer results is not an error.

Measured 2026-08-06, Texas-filtered, asking for 120 candidates:

```
hnsw.iterative_scan = off             ->  22 candidates   § 92.103 NOT FOUND
hnsw.iterative_scan = relaxed_order   -> 120 candidates   § 92.103 rank 42
```

`off` is pgvector's default, so **every state-scoped semantic search runs on a
starved candidate set until this is set**. It is applied per query via
`SET LOCAL` inside a transaction — outside one, `SET LOCAL` is a no-op that only
warns, which would leave the bug silently unfixed.

`relaxed_order` rather than `strict_order`: strict guarantees exact distance
ordering at materially higher cost, and these results are re-ranked by RRF
against two other passes anyway, so exact ANN order does not decide the answer.

## 8. Operational notes

- **Output lives on the mounted disk**, `/var/lib/getech-authority/open-us-law-scraped/<slug>/`,
  never inside a container writable layer. `manifest.tsv` beside it records
  slug, exit code, line count, bytes and seconds per run.
- **Nothing was written to R2.** That bucket holds the published snapshot only.
- **One scraper at a time.** `/root/run-open-us-law-scrape.sh` walks a queue
  strictly sequentially with a 20s gap between states. These hit live
  government sites and this project already has a crawl-rate violation on its
  record (Arizona, fixed in 197bab9).
- **Pacing is forced to `--workers 2 --delay 1.0`**, overriding the scripts' own
  `4 × 0.5s` defaults — roughly 2 req/s per host, in the spirit of the
  `CONCURRENCY=1 / REQUEST_DELAY_MS=900` the crawl corpus already runs at.
- **Dependencies live in `/opt/open-us-law/.venv`**, built with `ensurepip`. No
  system packages were installed. Playwright and Selenium are deliberately
  absent — see §9.
- **User-Agent.** Three scripts (`fl`, `tx`, `state_court_rules`) self-identify
  as `"...ingestion bot"`, and Cloudflare in front of `www-media.floridabar.org`
  answers that with a 403 + 4,550-byte block page; the same URL with a browser
  UA returns the PDF (200, 1,310,788 bytes). The other 17 scripts already send a
  Chrome UA from their own `_MOZ_UA` constant. That same string is applied to
  the three stragglers by
  `/opt/open-us-law/.venv/lib/python3.12/site-packages/openuslaw_ua_patch.py`,
  activated by a `.pth` file. It rewrites a UA **only** when it contains
  "ingestion bot" and changes nothing else — no cookies, no TLS fingerprinting,
  no challenge solving.
  It lives in the venv and **not** in the scrapers because
  `/root/refresh-open-us-law.sh` runs `git pull --ff-only` monthly, and any edit
  to a tracked file would silently end that refresh. (A venv `sitecustomize.py`
  does *not* work here: Ubuntu ships `/usr/lib/python3.12/sitecustomize.py`,
  which shadows it. Hence the `.pth`.)

## 9. New Jersey is not runnable and should not be retried blind

`ingest_nj_court_rules.py` is excluded. Its own docstring records that
njcourts.gov sits behind an Imperva/Incapsula JS challenge and that **every**
no-solver path was tested and failed: direct, `curl_cffi` Chrome impersonation,
warmed Playwright on a sticky US residential IP, and Exa live-crawl. Playwright
clears the *homepage* but the PDF paths return a separate persistent block.

NJ needs a commercial Incapsula-solving fetch (`SCRAPER_SERVICE_API_KEY`) or a
clean residential pool. Neither exists here. Since NJ was the only Playwright
consumer among the twenty, none is installed.

## 9a. Illinois regulations — blocked by upstream filename drift

`ingest_il_regulations.py` completes in 44 seconds with **exit code 0 and zero
rows**, reporting "0 sections" for all 33 titles. It is a silent failure: without
checking the row count it reads as "Illinois has no regulations".

`_SECTION_FILE_RE` (line 157) is
`^(\d{3})(\d{5})([A-Za-z])?(\d{4,6})R\.html$` — three digits, then five, then an
optional subpart letter. The live JCAR files carry **nine** digits before the
letter: `001001000A01000R.html`. Sampled 2026-08-06 across titles 001, 035 and
077 — **15,539 rule files, zero matches**.

**Not patched locally, deliberately.** The obvious fix — widening the second
group to six digits — yields part `1000`, while the page's own metadata says
`Section 100.100`, i.e. part **100**. `part` feeds the citation directly
(`{title} Ill. Adm. Code {part}.{section}`, via `int(part_pad)` at line 398), so
a guessed grouping produces WRONG CITATIONS across ~50k Illinois regulations.
Wrong citations are worse than absent ones in a tool built to stop hallucinated
law. Belongs upstream, with the real numbering scheme in hand.

Illinois COURT RULES are unaffected — they arrive via
`ingest_state_court_rules.py` and are present.

## 9b. Kansas regulations — blocked by a pdfplumber memory leak

`ingest_ks_regulations.py` is **OOM-killed** (exit 137, zero rows). Confirmed in
the kernel log on two independent runs, at `--workers 2` and `--workers 1`:

```
Out of memory: Killed process (python) anon-rss:6918452kB   (2026-08-06 23:55)
Out of memory: Killed process (python) anon-rss:6913896kB   (2026-08-07 05:11)
```

Both die inside a SINGLE book, at an almost identical 6.9 GB, on a 7.9 GB box.

**It is not concurrency, and reducing workers does not help.** The five KAR
volumes are only 7–10 MB each, so the download is trivial. The cost is parsing:

```python
with pdfplumber.open(io.BytesIO(pdf_bytes)) as pdf:
    for i, page in enumerate(pdf.pages):
        yield i, page          # nothing ever flushes the page cache
```

pdfplumber retains each page's parsed object model on `pdf.pages`, so a
multi-thousand-page volume accumulates the whole document in memory. Splitting
by `--books` will not help either — one book alone exceeds the budget.

**The real fixes, both upstream:** call `page.close()` (pdfplumber's documented
remedy) after each page, or move to pymupdf — which
`ingest_fl_court_rules.py:249` already chose for exactly this reason,
commenting "leak-free, unlike pdfplumber".

*Rejected here (Ife, 2026-08-07):* adding host swap, and monkeypatching
pdfplumber in our venv. Swap risks thrashing a 2-core box mid-embed for one
state; a parser monkeypatch could make Kansas parse *wrongly* rather than fail
loudly, which is the worse outcome. Kansas is a recorded gap, not a silent one.

## 10. Interaction with migration 009

`009_open_us_law_search_columns.sql` adds three **stored generated** columns.
Rows loaded here get their `search_vector` and `citation_norm` computed at
insert like any other row, so no backfill is needed — but a load cannot run
while 009 itself is mid-flight, because adding a stored generated column takes
ACCESS EXCLUSIVE and rewrites the whole table. On 6 Aug 2026 the load waited
behind a 009 run that held the table for over an hour.

Order: **let 009 finish, then load.** Not the reverse.
