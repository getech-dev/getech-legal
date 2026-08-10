# Handoff — Open US Law corpus, embeddings and hybrid search

Written 2026-08-07 ~12:00 UTC, mid-run. Numbers marked *live* change; re-read them
from the box before acting on them.

## 0. Read these first, in this order

1. `docs/open-us-law-scraped-load.md` — the column mapping, the search design, and
   every blocked state with its diagnosis.
2. `MEMORY.md` — decision log. Newest first. Never contradict an entry without
   flagging it.
3. `ERRORS.md` — the top entry is the most important thing in this handoff.

## 1. Access

| | |
|---|---|
| VPS | `root@161.129.65.119` (InterServer, `vps3535038.trouble-free.net`) |
| SSH key | `~/.ssh/id_ed25519_getech_dev` — the other keys are refused |
| NOT ours | `coolify.aa.ag` (83.228.220.166) is a different box. Nothing legal runs there. |
| App Postgres | container `8847643fc6d1`, db `getech_legal`, user `legal_app`. URL in `/root/.pg-url` |
| Vector Postgres | container `getech-vectors` (pgvector 0.8.6). URL in `/root/.vec-url` |
| OpenAI key | `/root/.openai-key`, mode 600. Read at run time; never bake it into a script |
| Worker sidecar | `getech-authority-store` — has node, `/app/*.mjs`, and the disk mount |
| Disk | `/var/lib/getech-authority` on host = `/authority-store` in the sidecar |

The sidecar is where every node script runs, via
`docker exec -e OPENAI_API_KEY="$(cat /root/.openai-key)" -e VECTOR_DATABASE_URL="$(cat /root/.vec-url)" getech-authority-store node /app/<script>`.

## 2. What is DONE and verified

**Scraping — 20 scrapers run, 175,168 rows loaded into `open_us_law_sections`.**
167,755 regulations across 12 states, 7,413 court rules across 7 states, under 18
per-state dated `snapshot_version` values (`scrape-<state>-<YYYY-MM-DD>`).

**Texas statute node crawl — 128,036 nodes on disk** at
`/var/lib/getech-authority/open-us-law-scraped/tx-statutes-nodes/`, including
**4,982 chapter names**. Join to `open_us_law_sections` on code + chapter parsed
from `act_id` proved at **99.6%** (122,443 of 122,936). NOT yet applied to the
database — see §5.

**Hybrid search — built, typechecked, 298/298 invariants passing.**
`packages/research/src/providers/open-us-law.ts` runs three passes concurrently
and fuses them by weighted RRF: citation (exact leads, near-miss via trigram),
keyword AND, keyword OR (weight 0.4, it is a noisy floor), semantic.

## 3. What is RUNNING (live)

**Statute embed**, `v2026.07`, ~1.13M of 2,046,009 and climbing.
- Supervisor: `docker exec … node /app/embed-supervisor.mjs --snapshot v2026.07 --batch 50000 --concurrency 2 --embed-batch 64`
- Log `/var/log/embed-supervisor-run2.log`, status `/var/lib/getech-authority/embed-supervisor.status.json`
  (written only at pass boundaries — a frozen file is NOT a stall, check the live count)
- **Live count is the only truth:**
  `docker exec getech-vectors psql -U vec -d getech_vectors -t -A -c "select count(*) from section_embeddings;"`

**Rate ceiling, not slack.** The account is capped at 1,000,000 tokens/min and the
run consumes all of it: 1M ÷ ~500 tokens per section ≈ 2,000 sections/min, which
matches observed throughput. Nothing will make this faster except a higher tier.

**Support processes**
- `/root/pipeline-status.sh` → appends a status line every 30 min to `/var/log/pipeline-status.log`
- `/root/embed-watchdog.sh` → kills an embedder child whose VECTOR COUNT has not
  moved for 20 min. Progress is measured by rows, not process liveness — a hung
  child is very much alive.

**Armed chains, in dependency order**
1. `/root/verify-then-measure.sh` — when the embed exits: verify 2,000 sampled
   vectors, and measure § 92.103 **only if verification passes**.
2. `/root/embed-scraped-when-loaded.sh` — embeds the 175,168 scraped rows after.
3. `/root/ks-resume.sh` — Kansas, book by book, gated on `verify exit=0`.

They deliberately never overlap: two embedders share one TPM budget.

## 4. THE MOST IMPORTANT LESSON — read `ERRORS.md`

A 2,046,009-row embedding run completed with **zero errors, 100% coverage, zero
stalls and a clean status file, and every vector was wrong.**

```js
function inputFor(row, maxChars = MAX_CHARS) { … }
const inputs = todo.map(inputFor);   // Array.map passes (element, INDEX, array)
```

`map` passed the index into `maxChars`, so every row was truncated to its own
position in the batch — row 0 got an empty body. A truncated input still yields a
valid, unit-normalised embedding, so nothing failed. **Coverage measured
existence, not correctness.**

Caught only by re-embedding a stored row and comparing: identical input to a
deterministic model must give cosine ≈ 1.0; stored vectors scored 0.52–0.96, and
similarity ROSE with batch position.

**Therefore: `scripts/verify-embeddings.mjs` is not optional.** Run it on a
sample after any embedding work, before believing any result. It fails on any
cosine below threshold and flags when mismatches cluster in low batch positions,
which is this bug's fingerprint. Verified clean at 350/350 on 2026-08-07 12:00.

Two related traps, both now fixed but worth knowing:
- **Not every 429 is throttling.** `insufficient_quota` is also a 429 and never
  clears by waiting. Treated as retryable, it turned a billing stop into a
  20s-per-row crawl that looked exactly like a hung process — low CPU, no
  sockets, no progress, no error. Two hours lost. Both scripts now fail fast on
  `FATAL_QUOTA` and retry only genuine throttling.
- **`hnsw.iterative_scan` defaults to `off`,** which starves a filtered search:
  HNSW explores `ef_search` neighbours across all 2M vectors, then the state
  filter discards nearly all of them. Measured: 120 candidates requested, 22
  returned. It is set per query via `SET LOCAL` **inside a transaction** —
  outside one, `SET LOCAL` is a silent no-op.

## 5. The open question — § 92.103, and whether chapter names are needed

The canonical failure: "residential lease security deposit refund" against Texas
should return **Tex. Property Code § 92.103** ("Obligation to Refund", Chapter 92
= residential). The trap is **§ 93.005** ("Obligation to Refund Security
Deposit", Chapter 93 = commercial) — a better lexical match and the wrong law.

**Measured on the CORRUPT index:** § 92.103 ranked 44th, and I concluded the
corpus lacked the residential/commercial distinction because `chapter_name` is
null for 92.1% of rows (populated for only 162,411 of 2,046,009).

**That conclusion is not safe.** When the same text was re-embedded correctly,
§ 92.103 came **1st**. The "we need a chapter_name backfill" finding may be an
artefact of the bug.

**So: do not crawl 39 more states until the corrected measurement is in.**
`/root/verify-then-measure.sh` runs it automatically and prints a verdict. Texas
is late in `act_id` order, so it embeds near the END of the run — the measurement
cannot be taken early.

If it turns out chapter names ARE still needed, the route is proven and cheap:
run the state statute scrapers (`scripts/state_scrapers/`, 40 states, they emit
`node_name` on chapter nodes) and join on code + chapter. NOT bespoke per-
publisher TOC parsers — that earlier estimate of 1–3 weeks was wrong.
`source_url` is a Texas-shaped shortcut only: TX groups ~25 sections per chapter
document, but CA/WA/AL/MI/NY/MD are one URL per section and NJ has two URLs for
55,000 rows.

## 6. Blocked, with diagnoses — do not re-test blind

| | why | fixable |
|---|---|---|
| **NJ court rules** | Incapsula JS challenge. Its own docstring records direct, curl_cffi, warmed Playwright and Exa all defeated | needs a commercial solver key |
| **IL regulations** | filename scheme drifted: regex expects 8 digits before the subpart letter, live files have 9. 15,539 files sampled, **zero** matches | upstream. A guessed widening yields part `1000` where the page says `100` — WRONG CITATIONS, worse than none |
| **KS regulations** | pdfplumber retains every page's object model: 6.9 GB for ONE book on a 7.9 GB box, OOM-killed twice. `--workers` does not help | upstream: `page.close()` or pymupdf. `ks-resume.sh` retries book-by-book on an idle box |
| NV (partial) | upstream act_id collision — Parts IX-A and IX-B both have a Rule 1 and Rule 4. 1,355 scraped → 1,349 loaded, 6 real rules dropped | report upstream |
| MT | documented upstream but `STATE_SCRAPERS` registers only ca, pa, il | n/a |

## 7. Not done, needs a decision

- **Semantic search is INERT in production.** The provider degrades to citation +
  keyword unless `VECTOR_DATABASE_URL` and `OPENAI_API_KEY` are set on the app.
  Setting them and redeploying is a production action and was deliberately left
  to Ife. Note the legal worker has NO MOUNTS — a rebuild destroys anything
  written inside it, which is why the sidecar exists.
- **Coolify env for the new key** — Ife asked for it; which of the four apps
  (`getech-legal-web`, `getech-legal-worker`, `getech-admin-web`,
  `getech-admin-monitor`) and whether to redeploy is unanswered.
- **RRF weights** are at parity for citation/AND/semantic, 0.4 for OR. One
  Minnesota query suggested semantic may deserve more than parity, but tuning on
  a single query is overfitting. Needs a small labelled relevance set.
- **Nothing has been committed to git.** All changes are working-tree only, on
  the main checkout at `C:\Users\Ife\Desktop\getech-legal` (branch
  `claude/uk-implies-echr`), except the docs in this worktree.

## 8. Files changed

Main checkout:
- `scripts/embed-open-us-law.mjs` — the map/index fix, shrink-on-retry, row cap,
  `EMBED_ACT_ID_PREFIX`, fail-fast on quota
- `scripts/embed-supervisor.mjs` *(new)* — batched passes, DB-derived progress
- `scripts/verify-embeddings.mjs` *(new)* — **the correctness gate**
- `scripts/search-open-us-law.mjs` *(new)* — hybrid search harness
- `scripts/measure-canonical-tx.mjs` *(new)* — the § 92.103 measurement
- `packages/research/src/providers/open-us-law.ts` — version predicate (the
  visibility fix), citation resolution, semantic pass, weighted RRF
- `packages/database/src/index.ts` — `vectorDatabase()`, optional by design
- `MEMORY.md`, `ERRORS.md`

Worktree `claude/sweet-brattain-fbb2f0`:
- `docs/open-us-law-scraped-load.md`, and this file

VPS (not in git): `/root/{run-open-us-law-scrape,load-scraped-open-us-law,
load-all-when-done,embed-scraped-when-loaded,verify-then-measure,ks-resume,
embed-watchdog,pipeline-status}.sh`, `/opt/open-us-law/.venv`, and
`openuslaw_ua_patch.py` + `zz_openuslaw_ua.pth` in that venv's site-packages.

**Never edit `/opt/open-us-law` itself** — `/root/refresh-open-us-law.sh` runs
`git pull --ff-only` monthly and any local edit silently ends the refresh. That
is why the User-Agent fix lives in the venv.

## 9. First things to do in the new session

```bash
# 1. Is it still moving? (the live count, not the status file)
ssh -i ~/.ssh/id_ed25519_getech_dev root@161.129.65.119 \
  'docker exec getech-vectors psql -U vec -d getech_vectors -t -A -c "select count(*) from section_embeddings;"'

# 2. Recent history
ssh … 'tail -5 /var/log/pipeline-status.log; tail -3 /var/log/embed-supervisor-run2.log'

# 3. When the embed finishes, the verdict lands here on its own
ssh … 'cat /var/log/verify-then-measure.log'
```

Do not trust "complete". Trust `verify-embeddings.mjs`.
