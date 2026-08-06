# Wisconsin Administrative Register — source findings

**Verified:** 2026-08-06, from the VPS (161.129.65.119), honest UA.
**Verdict:** `SOURCE-VERIFIED, NOT BUILT`. The corpus is reachable and permitted, but it is a
**two-level** corpus and a one-pass config would produce a confident partial (checklist A1).
Everything needed to build it is below.

**Perishability (checklist C1):** this verdict was taken 2026-08-06. Re-verify immediately
before building — do not build from these notes alone.

---

## 1. Permission — read the whole robots file

`https://docs.legis.wisconsin.gov/robots.txt`, read in full, not keyword-filtered (C3/E1).
Exactly **one** `User-agent: *` group and **no second wildcard group** (C4 checked). **No
`Crawl-delay`.** Disallowed:

```
/frame$  /frame/  /scroll/  /feed/  /doc/feed/  /breadcrumbs/
/preferences$  /preferences/
/search/results  /search/refs  /search/xref  /search/secaff   (both $ and ? forms)
/misc/lrb/lrb_reports/lrb_reports_1_3.pdf
```

`/code/register/*` and `/document/register/*` are **not** disallowed. Same host and same
posture as the executive orders already ingested as `us-wi-executive-orders`.

### The one real constraint — `/frame/` is disallowed and it matters

The issue landing page `/code/register/{year}/{issue}{part}` renders **no register content of
its own**: its `main_content` is ~800–1,200 characters of boilerplate describing what the
sections mean. The body is pulled from **`/frame/code/register/{year}/{issue}{part}`**, which
robots **disallows**.

**Do not fetch `/frame/…`.** It is not needed — see §3, the `/document/…` routes carry the
same content and are permitted.

---

## 2. Shape of the corpus

Root: `https://docs.legis.wisconsin.gov/code/register` → **71 year pages, 1956–2026**, all
HTTP 200.

Each year page links its issues as `/document/register/{issue}/{part}/toc`.
Harvested across all 71 years: **1,389 issue-parts** over **779 distinct issue numbers**
(issue `0` through `848`).

Part letters: `B` ×773, `A` ×163, `A3` ×137, `A1` ×135, `A2` ×134, `A4` ×47.

`/document/register/{issue}/{part}/toc` returns 200 for every one of the 1,389 and 302s to the
issue landing page. It is a reliable enumeration of the corpus, but it is an **index**, not
content.

---

## 3. The content endpoints are ERA-DEPENDENT — this is the trap

There is no single document URL that works across the whole range. Probed matrix
(`/document/register/…`, following redirects):

| issue range | `{n}/rules` | `{n}/{part}/rules_published` | `{n}/{part}/register_toc` |
|---|---|---|---|
| 0 – 481   | **200** | 404 | 404 |
| ~485 – ~499 | 404 | **200** | 404 |
| ~500 – ~7xx | 404 | **200** | **200** (from ~55x) |
| ~75x – 847 | 404 | 404 | **200** |
| 848 | 404 | 404 | 404 |

Boundaries bisected only approximately on purpose: **probing for the boundary is enumeration,
and a 404 is not evidence of absence** (checklist B3/B4). The authoritative answer is on each
issue's own landing page, which lists exactly the endpoints that exist for that issue:

- 1956 `1b` → `/document/register/1/insert`, `/document/register/1/rules`
- 1989 `400b` → `…/400/insert`, `…/400/remove`, `…/400/rules`
- 2014 `700b` → `/code/register/2014/700b/{insert,remove,register_link}` **and**
  `/document/register/700/B/{instructions,rules_published}`
- 2025 `829a1` → `/document/register/829/A1/register_toc`

Note the shape changes too: modern issues use `/code/register/{year}/{issue}{part}/…`
alongside `/document/register/{issue}/{part}/…`. A single regex over one shape will silently
miss whole eras — this is checklist **B6** (one publisher, multiple URL forms) exactly.

---

## 4. `register_toc` is an INDEX LAYER, not the full text

The publisher's own label is "Full text of the specified Administrative Register, except
Inserted Chapters published in the Register", which reads like a complete document. It is not.

Measured on `829/A1`: `register_toc` is 26,272 bytes of HTML with **5,439 characters** of main
content — the issue's table of contents plus per-item summaries (agency, chapters affected,
expiry dates). The substance sits in the items it links:

```
/code/register/2025/829A1/register/emr_effect/emr2421/emr2421
/code/register/2025/829A1/register/executive_orders/eo_249/eo_249
/code/register/2025/829A1/register/ss/ss_001_25/ss_001_25
```

Fetching one of those (`eo_249`) returns **720,969 bytes of `%PDF-1.6`** — a scanned filing.
So the real corpus is **issue → items**, two levels, mostly PDFs.

Building only `register_toc` would yield ~300 artifacts, pass every internal check, and report
`COMPLETE-vs-publisher-index` while holding **none of the actual filed instruments**. That is
failure mode **A1**, and it is why this source was left unbuilt rather than shipped.

### Category overlap to record before building (checklist A2b)

Register items include `…/register/executive_orders/eo_249/…`. Wisconsin executive orders are
**already in prod** as `us-wi-executive-orders` (1,859 objects, sourced from
`/document/executiveorders/{year}/{n}.pdf`). A register crawl will re-ingest some of the same
orders under different identifiers. Decide the ownership rule **before** crawling — prefer the
EO corpus for the orders themselves and record the register's copy as a cross-reference — or
coverage will be double-counted.

---

## 5. Build spec (for whoever picks this up)

Two sources, because one `url_template` cannot span the eras:

**`us-wi-register`** (modern, register_toc era)
- Level 1 index: the 71 year pages, extract `/document/register/([0-9]+/[A-Za-z0-9]+)/toc`.
- Level 2: fetch each issue's **landing page** and extract the content endpoints from it.
  Do **not** guess the endpoint from the issue number.
- Level 3: fetch the linked items (mostly PDFs).
- `archetype: nested-numeric-template` will not fit as written — level 1 coerces ids with
  `Number()`, which destroys `829/A1`. Either extend the runner or supply the level-2 landing
  pages as an explicit `inventory.index_url` array (the runner already accepts a seed list).

**`us-wi-register-rules`** (historic, `rules` era, issues 0–~481)
- Same level-1 enumeration; document endpoint `/document/register/{issue}/rules`.
- Content is the list of final rule orders published in that issue.

**Trap test** (both): a fabricated issue returns HTTP **404** with an HTML page whose `<title>`
is the requested path plus "not found" — e.g. `register/99999/Z9/register_toc not found`.
Verified for `0/B`, `1/B`, `400/B`, `829/A9`, `99999/Z9`. That title is a genuine **semantic**
discriminator (B2): the page names the identifier it could not find.

**Rate:** no `Crawl-delay` is published. Two sessions running this host concurrently at
~2.5 req/s each already produced `UND_ERR_CONNECT_TIMEOUT`. Stay at or below ~2.5 req/s
**in total across all sessions**, and check for a concurrent run first.

---

## 6. Wisconsin AG opinions — index located, not yet assessed

The brief recorded `doj.state.wi.us` as redirecting to the `wisdoj.gov` homepage with no
opinions path. There is another route on the already-cleared LRB host:

`https://docs.legis.wisconsin.gov/document/oag/top` → **302** → `/misc/oag`

That is the publisher's own canonical pointer for the OAG document family, exactly as
`/document/executiveorders/top` → `/code/executive_orders` proved to be the EO root (and it
did). `/misc/oag` has **not** been fetched or assessed — recorded here so the next session
starts from the right URL instead of re-deriving it. Coverage state for us-wi /
attorney-general-opinion remains **SOURCE-CANDIDATE**, never `NONE-EXIST`.
