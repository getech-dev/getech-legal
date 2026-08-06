# Overnight report 2 — session A

**Window:** 2026-08-06, ~02:15–03:45 UTC. **Lane:** az, fl, nv, or, ri, sc, ny, wy, wi.
**Nothing left in staging. Every source below is in prod, verified from the database.**

Counterpart document: `OVERNIGHT-REPORT.md` (session B). **These two sessions ran
concurrently on the same VPS, the same worktree and the same branch, and collided.** §5 is
the honest account of that; it is the single most important finding in this report.

---

## 1. What reached prod

Verified with `scripts/claude/corpus-audit.mjs`, which asserts **A4**
(`count(distinct stable_id) == count(*)`) and **A4b** (`count(distinct sha256) == count(*)`)
**scoped per source** — never across sources, since `us-wa-wac-archive` and
`us-wa-wac-current` legitimately share bytes.

| Source | Staged | In corpus | distinct stable_id | distinct sha256 | Size | Completeness |
|---|---|---|---|---|---|---|
| `us-wi-executive-orders` | 1869 | **1869** | 1869 | 1869 | ~706 MB | `COMPLETE-vs-publisher-index`, 0 anomalies, 0 collisions |
| `us-wy-statutes` | 43 | **43** | 43 | 43 | 37.8 MB | `COMPLETE-vs-publisher-index`, 0 anomalies, 0 collisions |
| `us-wy-constitution` | 1 | **1** | 1 | 1 | 0.3 MB | `COMPLETE-vs-publisher-index`, 0 anomalies, 0 collisions |

`us-az-executive-orders` (P3) was **already complete before this session began** — 49 objects,
49 distinct sha256, staging cleared, `COMPLETE-vs-publisher-index`. The brief's "an earlier
background run produced no output — diagnose" was already resolved: the config had been
rewritten at 02:04 and run successfully at 02:15. Nothing to fix. No AZ requests were made.

**Corpus-wide close-out.** `corpus-audit.mjs` was run across every source at handover:
**42 sources, 0 failing** — every one satisfies `objects == distinct stable_id == distinct
sha256`. `/srv/getech-staging` holds **0 files**. That satisfies the owner's standing
requirement, *"everything in prod, never on staging."*

A note on reading that clean sweep: it proves **integrity**, not **coverage**. A corpus can be
perfectly self-consistent and still be missing a fifth of its documents — `us-wi-executive-orders`
passed this exact audit at 1859 objects while ten orders were absent. Parity and uniqueness
are necessary and nowhere near sufficient (**A4b**).

---

## 2. P1 Wisconsin — executive orders **DONE**, register **NOT BUILT (deliberately)**

### Executive orders — 1,869 in prod, 1965–2026

The brief said the era pages "are 222 KB but appeared JS-rendered — zero EO text in raw
HTML". **They are not JS-rendered.** They are fully server-rendered and each carries its
orders **twice**: once as a plain `href="/document/executiveorders/{year}/{n}.pdf"` and once
inside an **HTML-entity-escaped** block (`&quot;/document/…&quot;`). A regex anchored on
`href="` against the escaped copy finds nothing, and the page looks client-side. Checklist
**E1** — the query shape could not see the answer.

Root proven, not assumed (**A1**): the publisher's own canonical pointer
`/document/executiveorders/top` issues `302 Location: /code/executive_orders`. The LRB itself
names that page the top of the EO family, and it enumerates exactly 10 governor eras
(1965 Knowles → 2019 Evers) with no sibling index. All 10 are seeded, so completeness is
measured against the whole corpus rather than one era.

**A2 caught a real defect, twice over.** The first build (session B's, committed as
`343d5f1`) used `extract: …([0-9]{4}/[0-9]+)\.pdf`, yielded **1859** ids, fetched and
promoted all of them, and reported `COMPLETE-vs-publisher-index` with **zero anomalies**. It
was not complete. Wisconsin numbers ten orders with a **trailing letter**:

```
1969/12a  1978/59a  1983/8a  1983/17a  1983/39a
1984/57a  1985/87b  1986/112a  1987/23a  1988/39a
```

A purely numeric pattern is *structurally incapable* of reaching them. Verified against the
corpus rather than inferred: all ten were absent, and **no object in the source had a
stable_id ending in a letter**. This is the Nevada `NRS-233F` failure repeating on a
different state. Extract corrected to `[0-9]+[a-z]?`; the publisher index now yields **1869**
and the source was re-run to completion.

Trap (**B2**): real `2019/1.pdf` → 302 → `/code/executive_orders/2019_tony_evers/2019-1.pdf`,
200 `application/pdf`, `%PDF-1.4`, 826,087 bytes — the redirect target *names the order
requested*. Fabricated ids (`9999/999`, `2019/99999`) return 404 with a 12,486-byte HTML page
whose `<title>` is the requested path plus "not found". `min_bytes: 15000` sits above that
error page and `%PDF` magic rejects it outright.

Coverage state (**D3**): `INGESTED (1965–present)`. The LRB's online collection **begins** at
1965; Wisconsin governors issued orders before then and they are not published here. This is
**not** `NONE-EXIST` for 1848–1964.

### Register — `SOURCE-VERIFIED, NOT BUILT`

Full detail in `wisconsin-register-findings.md`. Summary of why it was not shipped:

- The corpus is reachable and permitted. Root `/code/register` → **71 year pages, 1956–2026**,
  all 200. Across them, **1,389 issue-parts** over **779 distinct issue numbers** (0–848).
- **The full text is behind a robots-disallowed path.** The issue landing page renders ~800–1,200
  characters of boilerplate and pulls its body from `/frame/code/register/…`, and
  `Disallow: /frame/` is explicit. Not fetched. The permitted `/document/…` routes carry the
  same content, so this is a detour, not a block.
- **Content endpoints are era-dependent** and there is no single URL that spans the range:
  `{n}/rules` for issues 0–~481, `{n}/{part}/rules_published` for ~485–~7xx,
  `{n}/{part}/register_toc` for ~55x–847, and issue 848 has none. The URL *shape* also
  changes (`/code/register/{year}/{issue}{part}/…` appears alongside `/document/…`) — checklist
  **B6**.
- **`register_toc` is an index layer, not the full text.** Despite the publisher labelling it
  "Full text of the specified Administrative Register", `829/A1` is 26,272 bytes of HTML with
  **5,439 characters** of main content — a table of contents plus per-item summaries. The
  substance is in the items it links; fetching one (`eo_249`) returns **720,969 bytes of
  `%PDF-1.6`**.

Building only `register_toc` would have produced ~300 artifacts, passed every internal check,
and reported `COMPLETE-vs-publisher-index` while holding **none of the actual filed
instruments**. That is failure mode **A1** with the tooling cooperating. It was left unbuilt,
with a two-source build spec, rather than shipped as a confident partial.

One thing to settle *before* anyone builds it (**A2b**): register items include
`…/register/executive_orders/eo_249/…`, and Wisconsin EOs are already in prod under a
different identity scheme. A register crawl will re-ingest some of the same orders and
double-count coverage unless an ownership rule is fixed first.

### AG opinions — index located, not assessed

The brief recorded `doj.state.wi.us` as dead-ending at the `wisdoj.gov` homepage. There is
another route on the already-cleared LRB host: `/document/oag/top` → **302** → `/misc/oag` —
the same canonical-pointer pattern that proved the EO root. **`/misc/oag` was not fetched.**
Coverage state stays `SOURCE-CANDIDATE`, never `NONE-EXIST`.

---

## 3. P4 Wyoming — **unblocked, both sources in prod**

The standing verdict was `SOURCE-CANDIDATE, refused by the trap test`: a fabricated
`title99.pdf` returns 200 and a real 2.18 MB PDF, so "neither a 404 check nor a magic-byte
check distinguishes real from invented."

**The refusal was correct behaviour on a wrong premise. `title99` is not fabricated.**
Extracting the PDF's own text (zlib over its FlateDecode streams — no PDF library on the box)
gives:

> `TITLE 99 - NONCODIFIED STATUTES … CHAPTER 1 - MISCELLANEOUS WATER PROJECTS … 99-1-101. Definitions.`

It is genuine Wyoming law. The old config had simply chosen a **real document as its fake**.
Checklist **E2** in reverse: the evidence was re-read before the verdict was overturned.

Genuinely absent ids behave completely differently — `title43`–`title60`, `title98`,
`title100`, `title00` all return `Content-Type: text/html` and an **11,028-byte `<!doctype`
Angular shell**. So magic bytes discriminate perfectly; nothing was bypassed.

**The missing index was in JavaScript, not missing.** `wyoleg.gov` is an Angular SPA whose
statutes page is an 11 KB shell. The lazy-loaded `StateStatutesModule` bundle
(`/StateStatutes/StatutesConstitution` → `main-*.js` → `main-BirlKzmc.js` →
`chunk-DVqF_V5g.js`) **hard-codes all 44 absolute title PDF URLs**. That bundle *is* the
publisher's index — the same shape as the Texas AG inventory living in `<option>` labels.

**Three independent methods agree on the id set**, which is what **A1** asks for:

1. The JS index yields **44** ids: `title01`–`title42`, `title97`, `title99`.
2. A manual sweep of every id from `title00` to `title100`, classified by magic bytes, finds
   real PDFs at **exactly** 01–42, 97 and 99 and nothing else.
3. The publisher states its own size: *"Statutes are available as a complete set of 43 titles
   plus the Constitution."* → 42 codified titles + `title99` (Noncodified Statutes) = **43
   titles**, and **`title97` IS the Constitution** (its text opens `TITLE 97 - WYOMING
   CONSTITUTION / ARTICLE 1 - DECLARATION OF RIGHTS`).

Split into `us-wy-statutes` (43) and `us-wy-constitution` (1) so `corpus_type` is honest —
a user asking for Wyoming statutes should not be handed the constitution.

Currency (**A3**), from the publisher's own page: *"reflects the contents of the statutes as
they exist as of July 1, 2026."*

Permission (**C3/C4**): `wyoleg.gov/robots.txt` returns **404** — no robots.txt exists, so
there is no wildcard group, no `Crawl-delay` and no disallowed path. Recorded as *"no robots
published"*, deliberately **not** as *"permissive"*. Held to 2 req/s anyway.

**Known fragility:** `chunk-DVqF_V5g.js` is a content-hashed bundle name and changes on every
site rebuild. This fails **loudly** — the runner throws `inventory index … -> 404` and refuses
to run — never silently partial. Re-derivation steps are recorded in both configs.

---

## 4. P2 Florida — **not worked by this session**

`us-fl-statutes` was claimed and run by **session B** at 02:22 and was still fetching when
this session finished. To avoid a second collision on `leg.state.fl.us` it was left alone.
Research completed here and handed over rather than acted on:

- **`leg.state.fl.us/robots.txt`** read in full: three groups. `Drifter` and `SemrushBot` are
  fully disallowed; the single `User-agent: *` group disallows only `/employees/`. `/statutes/`
  is permitted. **No `Crawl-delay`.** Only one wildcard group (**C4** checked). A named-agent
  refusal is not a blanket refusal (**C3**).
- The brief's "FL 10s" `Crawl-delay` belongs to **`laws.flrules.org`** (session laws, already
  in prod), not to `leg.state.fl.us`.
- **`flrules.org/robots.txt`** (admin code) — 301s to the apex; followed, read in full. One
  `User-agent: *` group disallowing ten **specific documents** only.
  **`/gateway/Browse.asp` is not disallowed.** No `Crawl-delay`. `us-fl-admin-code` has a META
  entry ready; no config was written and **no flrules.org content was fetched**.
- **B1 warning for whoever finishes FL statutes:** a fabricated
  `URL=9999-9999/9999/9999.html` returns **HTTP 200**, not 404 — a 15,407-byte chrome page
  whose body reads *"The statute you have selected cannot be found."* Byte-length alone is a
  weak gate; real chapters carry `class="Section` (20× in chapter 1) and `View Entire Chapter`,
  and the fake carries neither. Use a semantic marker.
- **FL courts remain a hard WITHHOLD** — not probed, not fetched.

---

## 5. The collision — what actually happened

This is the finding with the longest shelf life, and session B recorded the same thing
independently as checklist **E6**.

`run-to-prod.sh` has **no locking**. At **02:27:20Z and 02:27:37Z**, seventeen seconds apart,
two sessions started `run-to-prod.sh us-wi-executive-orders`. Evidence: two `trap_test` events
in `/srv/getech-staging/_logs/us-wi-executive-orders.jsonl`. Three concrete harms:

1. **The publisher was crawled twice.** Combined rate against `docs.legis.wisconsin.gov` was
   ~5 req/s instead of the ~2.5 either config intended — an external cost from internal
   disorder.
2. **One run died at ~524 of 1859** on a single `UND_ERR_CONNECT_TIMEOUT`. The runner had no
   retry, so one transport blip — no 403, no 429, nothing the host actually said — discarded
   ten minutes of work.
3. **A config was silently swapped mid-flight.** A config uploaded here at ~02:25 was
   overwritten by the other session at 02:27:02, seconds before the run started. The run
   therefore executed *someone else's* config — which is exactly how the 1859-vs-1869 defect
   reached prod under a `COMPLETE` label.
4. **`run-to-prod.sh` was edited at 02:28:19 while a run was executing it.** Bash reads scripts
   incrementally by byte offset, so the tail was mangled: `line 82: ar: command not found`,
   `line 91: syntax error near unexpected token 'done'`, and a duplicated success line. The
   critical work had already completed — but **the script's own output could not be trusted**,
   and the promotion was confirmed only by querying the database directly.

Mitigations left behind: `scripts/claude/LANE-NOTES.md` (claims list + a pre-flight check),
and `corpus-audit.mjs` so any session can verify a corpus from the DB rather than from a log
that a concurrent writer may have overwritten. **Neither is a lock.** The real fix is one
writer per resource.

**Deliberate restraint:** on discovering session B mid-run on `us-fl-statutes`, this session
stopped competing for it, reverted its own runner patch in favour of session B's better
version (which adds `--resume` as well as retry), and moved to work nobody else was doing.

---

## 6. Explicitly NOT complete

- **`us-wi-register`** — researched thoroughly, **not built**. Two-level corpus; build spec in
  `wisconsin-register-findings.md`. Nothing fetched beyond probes.
- **Wisconsin AG opinions** — index URL located (`/misc/oag`), **never fetched or assessed**.
  `SOURCE-CANDIDATE`.
- **`us-fl-statutes` / `us-fl-constitution`** — session B's, in flight at handover. Not
  verified by this session.
- **`us-fl-admin-code`** — robots cleared, META entry added, **no config, nothing fetched**.
- **The four `unverified` staging-era sources** (`us-nv-nrs`, `us-or-ors`, `us-ri-statutes`,
  `us-fl-session-laws`) are in prod but their **completeness claims were never independently
  re-derived by this session.** Session B reports having vindicated RI and SC (commit
  `f4d8437`); NV, OR and FL session laws were not checked here. Do not read their presence in
  prod as a completeness verdict.
- **Hard blocks untouched, as instructed:** CA regulations, NY regulations, FL courts, PA Code,
  AZ regulations/register, Michigan (not a single request to `legislature.mi.gov`), and all
  `us-tx-*` / `us-de-*`.

## 7. Rate discipline observed

| Host | Published `Crawl-delay` | Used | Throttles |
|---|---|---|---|
| `docs.legis.wisconsin.gov` | none | ~2.5 req/s | 0 |
| `www.wyoleg.gov` | no robots.txt at all | 2 req/s | 0 |
| `www.leg.state.fl.us` | none | probes only | 0 |
| `azgovernor.gov` | 10 s | not touched (already complete) | — |

Honest UA throughout: `getech-legal/1.0 (public-law archive; +contact: net@aa.ag)`. No browser
impersonation, no allow-listed-crawler impersonation, no bot-challenge worked around. Zero
`403`/`429`/`503` responses across the session; the only transport failure was the
self-inflicted connect timeout from running two crawlers at once.

`automation_status` is `candidate` on every source written here. **No ingester certified its
own permission** (**D2**).
