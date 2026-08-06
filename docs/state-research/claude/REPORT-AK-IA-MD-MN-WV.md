# Alaska, Iowa, Maryland, Minnesota, West Virginia — ingestion report

**Session:** session C, sole writer for `us-ak`, `us-ia`, `us-md`, `us-mn`, `us-wv`.
**Date:** 2026-08-06. Every piece of evidence below was derived from the publishers on that date.
**No other jurisdiction was touched.** No `scripts/ingest-*.mjs` was modified. `main` was not touched.

Before starting any source I asserted that no other process held it: `ps aux | grep archetype-runner`
returned nothing, `/srv/getech-staging` held no source directories, and a claim line was appended to
`/opt/getech-claude/LANE-NOTES.md`. All five states were previously untouched, so no existing corpus was
at risk. My runs were sequenced into lanes so that **only one crawl ever hit a given publisher at a
time** — including a guard that makes a lane wait out one of *my own* leftover processes, because a
publisher cannot tell the difference between two agents and two of my own runs (checklist E6).

---

## 1. Sources built

| source_id | category | publisher-index count | inventory source |
|---|---|---|---|
| `us-ak-statutes` | statute | 942 chapters | 47 title TOCs (publisher) |
| `us-ak-aac` | regulation | 892 chapters | 23 title + 85 part TOCs (publisher) |
| `us-ia-code` | statute | 1,870 chapters | 16 title indexes (publisher) |
| `us-ia-iac` | regulation | 1,815 chapters | 77 agency indexes (publisher) |
| `us-md-statutes` | statute | 39,571 sections | GetSections API x 36 articles |
| `us-md-constitution` | constitution | 303 sections | GetSections API x 29 articles |
| `us-md-comar` | regulation | 12,540 regulations | 1,324 chapter pages (publisher) |
| `us-md-executive-orders` | executive-order | 182 orders | 48 year containers (publisher) |
| `us-mn-statutes` | statute | 1,133 chapters | 105 part indexes (publisher) |
| `us-mn-rules` | regulation | 832 chapters | numeric Table of Chapters |
| `us-mn-constitution` | constitution | 1 document | publisher page |
| `us-wv-code` | statute | 31,300 sections | publisher sitemap.xml |

Final database-verified counts are in §7. Where §1 and §7 disagree, **§7 is the truth**.

---

## 2. What is NOT complete — stated plainly

- **`us-wv-csr` (West Virginia Code of State Rules) is NOT INGESTED.** The one core category I could
  not build. Detail in §5. Coverage state **SOURCE-VERIFIED, NOT INGESTED** — explicitly *not*
  `NONE-EXIST`: the rules exist, and I located both the publisher's inventory and its document
  endpoint.
- **Maryland county and municipal codes are NOT INGESTED** (`l1`–`l24`, `baltc`, `municc`), nor `acts`
  (Chapter of the Acts), nor six constitutional-article dropdown entries (`c2a`, `c16a`, `c20a`,
  `c20b`, `c20c`, `c27a`). Detail in §4.3. Coverage state **SOURCE-CANDIDATE**.
- **Alaska AAC title front matter (9 nodes) is deliberately excluded** from the regulation corpus (§4.1).
- **West Virginia's 2,511 chapter and article container pages are deliberately not ingested** as
  statutes — they are index layers, not instruments (§4.5).
- **All remaining categories** (session laws, registers, court rules, most executive orders, AG
  opinions) were probed for reachability only and are **not** ingested (§6). **Nothing in §6 may be
  surfaced to a user as "there are none."**

---

## 3. The finding that mattered most

West Virginia is the sharpest case of checklist B1b/B1c I have seen, and it decided the design of every
HTML source in this batch.

`https://code.wvlegislature.gov/1-1-999/` — a section that does not exist — returns:

- **HTTP 200**
- **37,584 bytes**, against 38,252 for the real `1-1-1`: a 1.7% difference
- a `<title>` reading `West Virginia Code | &sect;1-1-999` — **the publisher echoes the fabricated
  identifier straight back into the page title**

Status, byte length and a title-based self-identification check all pass. What is actually served is
the **Chapter 1 page**. An ingester relying on any of those three signals would have filled the corpus
with chapter pages labelled as sections and reported `COMPLETE-vs-publisher-index` with zero anomalies.

Only the document **body** discriminates: a real section page contains the literal `§1-1-1.` four
times; the fabricated page contains `§1-1-999.` zero times.

**This was proven, not assumed.** Same config, gate removed, everything else identical:

```
[zz-gate-negative-test] TRAP TEST FAILED: fake path passes content assertion — assertion too weak
```

Gate present:

```
[us-wv-code] trap ok (real 38252b, fake 200)
  inventory: 31300 ids from publisher index
```

The pre-existing assertion genuinely accepts the fabricated page. The gate is what rejects it.

### The gate

An **additive, opt-in** check in `scripts/claude/archetype-runner.mjs`
(`content_assertion.must_contain_all_template`, plus an any-of variant). It renders a template against
the document's own identifier variables and requires the fetched body to contain the result as an
**exact literal**. Configs that set neither field behave exactly as before.

Four checklist items shaped it:

- **B1d — no substring matching.** The needle carries its delimiters, so `§1-1-1.` cannot be satisfied
  by `§1-1-11.`, and `id="/us/md/exec/comar/08.18.01.02"` cannot be satisfied by a longer id.
- **B1e — every branch runs the full check.** A configured template with missing identifier variables
  **fails**; it never skips. The trap test refuses to run unless `trap_test.vars` *and*
  `trap_test.fake_vars` are both supplied, so the real and fake branches are gated identically.
- **Rendering normalisation.** Maryland renders section `1-101` as `&sect;1&ndash;101.` — HTML entity
  plus en dash. The gate normalises `&sect;`/`&#167;`, the whole dash family and `&nbsp;` first.
  Verified across shapes: `gag 1-1A-01` → `&sect;1&ndash;1A&ndash;01.`; `gab 1-309.1` →
  `&sect;1&ndash;309.1.`.
- **B2 — the fake must be proven absent first.** Every trap fake here was confirmed absent against the
  publisher's own inventory before use. For WV I deliberately chose a fabrication **inside a real
  chapter** (`1-1-999`, where article 1-1 has sections 1–6), because an out-of-range id like `99-99-99`
  honestly 404s and would have tested nothing.

---

## 4. Per-state findings

### 4.1 Alaska — the document mechanism is not on the page

`akleg.gov/basis/statutes.asp` is a shell: its title list is in-page fragments (`#01`), there are no
per-document URLs, and the page itself says "This page is no longer used". Guessing from the URL would
have produced nothing.

Reading `/scripts/statutes.js` in full (checklist E1) exposed the real server contract on that same
`.asp`:

- `?media=js&type=TOC&title={id}` — **the publisher's own index**
- `?media=print&secStart={a}&secEnd={b}` — **the document text**

**Root proven (A1):** the statutes page names Title 1 through Title 47 and nothing else; all 47 title
TOCs are seeded. The AAC page names Title 1 through Title 23; all 23 are seeded.

**Hidden intermediate level (A2c) — this would have silently eaten most of the AAC.** The AAC tree is
not uniform. Small titles go Title → Chapter (title 1 emits chapter `1.05` directly). Large titles
interpose a **Part**: title 3 emits `3p1, 3p2 … 3p19` and **no chapters at all**. A walker reading only
title TOCs would have found a handful of chapters and reported success. The config seeds all 23 title
TOCs **plus all 85 part TOCs** discovered from them — 108 seeds, yielding 901 ids.

**Padding (B4), verified against a live index entry rather than convention:** the AAC TOC requires an
**unpadded** title. `?title=3` returns 3,008 bytes; `?title=03` returns **zero**. The statutes TOC on
the same host accepts both. Seeds are unpadded.

**Excluded and recorded (B8):** 9 of the 901 AAC ids are title self-reference nodes of the form `N.0`
(`3.0`, `5.0`, `6.0`, `7.0`, `8.0`, `11.0`, `12.0`, `13.0`, `19.0`). Printing `3.0` returns the title's
front matter — its parts listing and an editorial renumbering table — **not regulations**. Including
them in a corpus typed `regulation` would be dishonest. Chapter corpus = **892**.

**Leaf is the instrument (D4):** the chapter print for `01.05` is 8,650 bytes of enacted text ("The
bulk formal revision of the laws of Alaska which was authorized by AS 24.20.070 …"); the TOC layer for
the same chapter is 1,680 bytes of headings only. The print layer is stored.

**Trap:** Alaska returns HTTP 200 with a **zero-byte body** for fabricated ids. `48.05` (Alaska has no
Title 48) and `24.05` (the AAC has no Title 24) were both confirmed empty before use.

**Robots (C3 + C4).** `akleg.gov` publishes **two** `User-agent: *` groups and both were parsed. The
first is `Allow: /` with `Content-Signal: search=yes,ai-train=no,use=reference`; the second is a long
Disallow list in which the only `/basis/` path refused is `/basis/get_jrn_page.asp`, which I never
fetch. Named-agent refusals (ClaudeBot, GPTBot, CCBot, Amazonbot, Bytespider, Google-Extended,
Applebot-Extended, meta-externalagent) are specific agents, not a blanket refusal; my UA is
`getech-legal/1.0`, is not among them, and was never disguised as one. No `Crawl-delay` is published.
The `ai-train=no` signal is honoured — this is a reference archive of public law, not training data.

### 4.2 Iowa — the URL convention in the brief was wrong

The brief gave Iowa's regulations as `legis.iowa.gov/docs/iac/chapter/{agency:02d}/{chap}.pdf` and
called it CONFIRMED. **It is not the live convention.** Re-derived from the publisher's own hrefs
(checklist E1):

```
/docs/iac/chapter/{pubDate}.{agency}.{chapter}.pdf     e.g. 08-05-2026.7.2500.pdf
```

- **Iowa Code:** root `/law/iowaCode` names 16 titles (I–XVI); all 16 title indexes are seeded.
  **1,870 chapters**, of which **954 carry a trailing letter** (`10A`, `12G`, `100A` …). A numeric model
  would have missed **more than half this corpus** — A2/A7, the failure that has already shipped three
  states incomplete. Ids are extracted and compared as strings. Edition pinned to Iowa Code 2026 so the
  corpus is one coherent edition rather than drifting to 2027 mid-run.
- **Iowa Administrative Code:** root `/law/administrativeRules/agencies` names **77 agencies**; all 77
  chapter indexes are seeded. **1,815 chapters**. Official edition dated **08-05-2026**, read from the
  publisher's own index on the day of the run — zero publication cycles behind (A3). Chapter PDFs are
  stored rather than the whole-agency PDF, so rules stay addressable chapter by chapter.
- **Padding (B4):** Iowa chapter files are **unpadded** — the index links `1.pdf`, not `01.pdf`.
- **Traps:** `999Z.pdf` → HTTP 404 with an 11,844-byte HTML error page; a fabricated IAC chapter → HTTP
  302 to a non-PDF. Both fail magic bytes and content-type against real `%PDF-1.7` documents.
- **Robots:** `www.legis.iowa.gov/robots.txt` has one `User-agent: *` group with a single rule,
  `Disallow: /chambers/`, and no `Crawl-delay`. The apex host without `www` serves "Server Unavailable",
  so every request uses `www`.

### 4.3 Maryland — the inventory is in the page's own JavaScript, and the two publisher indexes disagree

`mgaleg.maryland.gov/mgawebsite/Laws/Statutes` looks like a dead end: the article list is a `<select>`
and section lists are built client-side. Reading the page's inline script exposed the two endpoints the
page itself calls:

- `/mgawebsite/api/Laws/GetArticles`
- `/mgawebsite/api/Laws/GetSections?articleCode={code}`

**Two publisher indexes that disagree — A1/A2 in a new costume.** The server-rendered `<select>` offers
**98** entries; the JSON index the same page calls returns **65**. I did not simply take the larger.
Each of the 33 extra entries was tested: **every one returns an empty section list**, and fetching one
directly (`article=c20a`) returns the publisher's "File Not Found" body. They are dropdown entries this
endpoint does not serve — the 24 county codes `l1`–`l24`, `baltc`, `municc`, `acts`, and six
constitutional-article variants. They are **recorded, not dropped**, with coverage state
**SOURCE-CANDIDATE**: Maryland county codes and the Baltimore City Charter are real law published
elsewhere, and this report must not be read as saying they do not exist.

**The identifier is `DisplayText`, not `Value`.** The API returns `{"DisplayText":"1-101","Value":"100"}`.
`Value` is an internal ordinal (100, 200, 300 …). Treating it as the identifier would have been exactly
the A7 error in new clothes. **39,571 statute sections** and **303 constitutional sections**, taken as
strings; **3,326** of the statute ids are non-plain (`1-1A-01`, `10-2A-05.1`, `10-13A-04` …).

**A real document recovered from an anomaly.** The first `us-md-constitution` run finished
`INCOMPLETE-vs-publisher-index` with exactly one anomaly: `c0/48`. I investigated rather than reporting
it as absence. The document is real — Article 48 of the Declaration of Rights, the 2024
reproductive-freedom amendment. Maryland renders 46 of the 47 Declaration of Rights sections as
`&sect;47.` but renders this one as `&sect;Article 48.`. **The gate was wrong, not the publisher.** I
added the any-of variant, widened the config to accept both renderings, and re-ran — after waiting for
the other Maryland lane to finish, so the publisher was never crawled by two of my own processes at
once. Result: **303/303**.

**COMAR moved publisher, and the old host still answers (A3).** The brief pointed at
`dsd.maryland.gov`, which still resolves and still serves a COMAR page. Reading that page in full
rather than assuming shows the Division of State Documents' own notice: *"COMAR has a new home! As of
March 2026, the official online home of COMAR is regs.maryland.gov"*. Building against the old host
would have sourced the corpus from a superseded front end.

**COMAR's published index is not its leaf (A2c + D4) — the finding that decides the source.**
`regs.maryland.gov/us/md/exec/comar/index.json` is a complete machine-readable index: 36 titles, 546
subtitles, 1,372 chapters — every node marked `container`. It stops there. Sampling 25 chapters at
random, **24 have a fourth level below the published index**: the individual regulations. And the
chapter page is not the instrument — chapter `08.18.01` is 1,138 characters of effective-date history
("Regulation .03B amended effective October 14, 2002 …"), while regulation `08.18.01.02` carries the
operative text ("This subtitle does not apply to: A. An activity listed below in this section, if
approved by the Department or United States Coast Guard …"). **A build against `index.json` alone would
have produced 1,372 artifacts, passed every integrity check, and held zero regulations.** The source
seeds the 1,324 non-executive-order chapter pages as indexes and stores the **12,540 regulations** they
list.

**Category overlap handled explicitly (A2b).** COMAR Title 01 Subtitle 01 is not regulations — it is
the Governor's executive orders, one container per year, 1971–2026. Those 48 year containers are
excluded from `us-md-comar` and ingested separately as `us-md-executive-orders` (**182 orders**), so
coverage is not double-counted and an executive order is never labelled a regulation.

**Robots.** `mgaleg.maryland.gov/robots.txt` returns **HTTP 404** — the publisher has no robots.txt at
all. Recorded as *"no robots published"*, **not** as "permissive by assumption": there is no wildcard
group, no `Crawl-delay` and no disallowed path, so C3 and C4 are vacuous there and the ceiling is mine
to set. `regs.maryland.gov` publishes **three** `User-agent: *` groups; all three were parsed, and the
third (`Disallow: /_*`) does not cover the `/us/md/exec/comar/` paths fetched.

### 4.4 Minnesota — the compilation-copyright question, answered from primary sources

I was told to read the Revisor's terms before ingesting and to mark **WITHHOLD** if they forbid it.
What I actually found, all from the publisher:

1. `robots.txt` has **one** `User-agent: *` group disallowing only `/alpha/`, `/beta/`,
   `/search/doc_result.php`, `/bills/status_results.php` and `/rules/status/result`. **`/statutes/`,
   `/rules/` and `/constitution/` are not disallowed**, and no `Crawl-delay` is published. There is no
   second wildcard group (C4 checked).
2. **There is no terms-of-use or copyright page.** `/copyright/` and `/terms/` both return **HTTP 404**.
   The string "copyright" does not appear on the statutes home page, the rules home page,
   `/statutes/info`, or on any statute or rule page I fetched.
3. The only copyright assertion I could trace to a primary source is **Minn. Stat. § 3C.12, subd. 2(m)**,
   which directs the revisor to send copies of the printed statutes to the Library of Congress *"for
   copyright and depository purposes"*. That is a registration of the **printed compilation**. It is not
   a term of use attached to the website and it does not prohibit retrieval. I also read **§ 3C.10**
   (publication powers) and **§ 3C.13** (legal status) in full; neither restricts anything.
4. Pages carry *"Official Publication of the State of Minnesota, Revisor of Statutes"*.

**Verdict: not a WITHHOLD.** No publisher term forbids this. The compilation-copyright claim is recorded
in all three Minnesota configs so a human reviewer sees it. `automation_status` stays `candidate`; this
ingester neither grants nor implies permission.

**Structure.** The `/statutes/` page is the publisher's "2025 Table of Chapters" but renders its
chapters client-side; the same page exposes the server-rendered part indexes it groups them under. All
**105 parts** are seeded and **every one returned at least one chapter**, so the seed set is the root and
not a slice of it. **1,133 chapters**, of which **538 carry a trailing letter** — just under half the
corpus is unreachable under a numeric model. Rules use the numeric Table of Chapters at
`/rules/numerical/` as root (organised by chapter, so nothing can sit outside it, unlike the agency
list): **832 chapters**.

**D4 checked on both.** `/statutes/cite/3C` is a Table of Sections (1,182 characters, headings only);
`/statutes/cite/3C/full` is the enacted text (34,102 characters). `/rules/7000/` is a Table of Parts
(1,866 characters); `/rules/7000/full` is the adopted rule text (74,769 characters). **A one-pass build
on the chapter pages would have produced 832 rule artifacts, passed every integrity check, and held no
rule text at all.** The `/full` layer is stored.

**A collision check earning its keep.** The first `us-mn-constitution` run **failed** with a stable-id
collision. Cause: the runner compiles every inventory regex with the `gi` flag, my seed token was the
phrase "Constitution of the State of Minnesota", and the page carries it in two different casings — two
distinct captures rendering to one stable id. The check refused rather than quietly storing the
document twice. Fixed by seeding on a token that is unique regardless of case.

### 4.5 West Virginia — an exact two-method agreement, and a category I could not build

**Root (A1):** `robots.txt` points at `sitemap.xml`, and that sitemap is the publisher's complete URL
set — 5.5 MB, 33,812 URLs, `lastmod 2026-08-03`: 139 chapters, 2,372 articles, **31,300 sections**.

**Cross-checked by an independent method, exactly.** The sitemap lists 139 chapter URLs. The chapter
menu rendered into every page of the site names 139 chapters. **The two sets are identical — zero in one
and not the other.** All 31,300 section ids match the extract pattern with **zero unclassified
leftovers**.

**Identifier shapes (A7).** Lettered chapters (`11A`, `17G`, `24F`, `29C`), lettered articles
(`11-13AA`, `10-1A`), lettered sections (`1-2-2A`, `10-1-11A`), decimal sections (`48-1-233.1` …
`48-1-235.5`) and **parenthesised** sections (`11-2-5(56)`, `11-2-5A(2)`). The gate was verified on the
awkward ones: `48-1-233.1`, `11-2-5(56)`, `11A-1-1` and `64-1-1` each name their own id four times.

**Granularity (D4).** Section pages carry enacted text; article pages carry only section headings;
chapter pages carry only article headings. The 31,300 section pages are stored; the 2,511 container
pages are deliberately not ingested as statutes.

---

## 5. `us-wv-csr` — SOURCE-VERIFIED, NOT INGESTED

The one core category I could not deliver. Precise, rather than a silent hole (checklist D3).

What I established:

- **Access is permitted.** `apps.sos.wv.gov/robots.txt` has one `User-agent: *` group; the only
  `/adlaw/` path refused is `/adlaw/executivejournal/senateconfirmation/`. `/adlaw/csr/` is allowed and
  no `Crawl-delay` is published.
- **The publisher's inventory exists and I have it.** The `ddlTitleSeries` dropdown on
  `apps.sos.wv.gov/adlaw/csr/` enumerates **2,589 title-series identifiers** (`1-01` … `225-01`, plus
  `N-A` and `SC-NA`) — the same shape as the Texas AG inventory that lived in `<option>` labels (E1).
- **The document endpoint exists and serves real law.** `readfile.aspx?DocId={n}&Format=PDF` returns
  genuine `%PDF` documents (sampled at 250 KB, 444 KB and 1.5 MB); invalid ids return HTTP 500 with a
  3,490-byte error page, so present and absent are cleanly distinguishable.

**Why it is not built:** there is no GET route linking the two. `DocId` is an opaque internal integer
with no published mapping to a title-series, and the SOS system holds every historical filing, so
enumerating `DocId` blindly would produce PDFs I could neither name nor date and would mix superseded
filings with current rules. The only mapping is the ASP.NET WebForms **POST** search — an ~1 MB
`__VIEWSTATE` plus `__EVENTVALIDATION` — which the GET-only archetype runner cannot express. One POST
attempt with a correctly harvested viewstate returned HTTP 500.

**No bot-challenge was encountered and none was worked around.** This is a capability gap in our runner,
not a block by the publisher.

**Concrete next step:** add a POST-capable inventory step that submits the CSR search once per
title-series (2,589 requests) to harvest the `readfile.aspx?DocId=` link for the current rule, then feed
those pairs to the runner as a `{title-series → DocId}` inventory. The **title-series id, not the
DocId, must be the `stable_id`**.

---

## 6. Other categories — probed only, nothing ingested

Reachability probes only, from the VPS on 2026-08-06. **None of these is a coverage claim, and a 404
here means "my URL guess was wrong", never "the law does not exist".** Only a sourced `NONE-EXIST` may
ever surface to a user as "there are none", and nothing in this table is one.

| state | category | probe result | coverage state |
|---|---|---|---|
| AK | constitution | `akleg.gov/basis/folio.asp` 200 | SOURCE-CANDIDATE |
| AK | administrative/executive orders | `gov.alaska.gov/administrative-orders/` 200, 288 KB | SOURCE-CANDIDATE |
| AK | court rules | `courts.alaska.gov/rules/index.htm` 200 | SOURCE-CANDIDATE |
| AK | AG opinions | `law.alaska.gov/.../opinions.html` 302 (redirect not followed) | SOURCE-CANDIDATE |
| AK | session laws | my guessed URL 404s | UNPROBED — the guess was wrong, not the law absent |
| IA | court rules | `legis.iowa.gov/law/courtRules` 200 | SOURCE-CANDIDATE |
| IA | constitution / acts / exec orders / AG opinions | my guessed URLs 404 | UNPROBED — guesses wrong, not absent |
| MD | Maryland Register | `regs.maryland.gov/us/md/exec/register` 200; `index.json` already exposes Volume 53 issues with per-issue JSON | SOURCE-VERIFIED — same publisher and permission posture as `us-md-comar` |
| MN | session laws | `revisor.mn.gov/laws/` 200 | SOURCE-CANDIDATE |
| MN | State Register | `revisor.mn.gov/state_register/` 200 | SOURCE-CANDIDATE |
| MN | court rules | `revisor.mn.gov/court_rules/` 200 | SOURCE-CANDIDATE |
| WV | Administrative Register | `apps.sos.wv.gov/adlaw/registers/` 200 | SOURCE-CANDIDATE |
| WV | constitution / acts / AG opinions | my guessed URLs 404 | UNPROBED — guesses wrong, not absent |

The Maryland Register is the clear next build: the publisher already exposes it through the same
Open-Law-Library JSON index used for COMAR, on a host whose robots posture is documented above.

---

## 7. Final verification

All fetch runs are index-derived and every one of them was gated, trap-tested and checked for
stable-id collisions. The table records **the state at the moment this report was written**; a detached
completion chain (`/opt/getech-claude/finish-C.sh`) was still working through the last promotions and
the West Virginia resume. It runs **strictly one crawl and one promotion at a time**, uses `--resume`
throughout so nothing already retrieved is fetched again, and finishes with a corpus audit written to
`/var/log/getech-claude/finish-C.out`.

### Fetch results (against the publisher's own inventory)

| source | publisher index | retrieved | anomalies | collisions | fetch verdict |
|---|---|---|---|---|---|
| `us-mn-statutes` | 1,133 | **1,133** | 0 | 0 | COMPLETE |
| `us-mn-rules` | 832 | **832** | 0 | 0 | COMPLETE |
| `us-mn-constitution` | 1 | **1** | 0 | 0 | COMPLETE |
| `us-ia-code` | 1,870 | **1,870** | 0 | 0 | COMPLETE |
| `us-ia-iac` | 1,815 | **1,815** | 0 | 0 | COMPLETE |
| `us-md-constitution` | 303 | **303** | 0 | 0 | COMPLETE (after gate fix) |
| `us-md-executive-orders` | 182 | **182** | 0 | 0 | COMPLETE |
| `us-md-comar` | 12,540 | **12,540** | 0 | 0 | COMPLETE |
| `us-md-statutes` | 39,571 | **39,571** | 0 | 0 | COMPLETE (after gate fix) |
| `us-ak-statutes` | 942 | **942** | 0 | 0 | COMPLETE (after gate fix) |
| `us-ak-aac` | 892 | 681 at time of writing | — | 0 | IN FLIGHT — resuming |
| `us-wv-code` | 31,300 | 8,708 at time of writing | — | 0 | IN FLIGHT — resuming |

### In the corpus at time of writing (read from the database)

| source | objects | distinct stable_id | distinct sha256 | MB |
|---|---|---|---|---|
| `us-ia-code` | 1,870 | 1,870 | 1,870 | 134 |
| `us-ia-iac` | 1,815 | 1,815 | 1,815 | 272 |
| `us-md-constitution` | 303 | 303 | 303 | 18 |
| `us-md-executive-orders` | 182 | 182 | 182 | 3 |
| `us-mn-statutes` | 1,133 | 1,133 | 1,133 | 191 |
| `us-mn-rules` | 832 | 832 | 832 | 146 |
| `us-mn-constitution` | 1 | 1 | 1 | 0 |
| `us-ak-statutes` | 761 → 942 | promotion in progress | | 28 |
| `us-md-comar` | 2,502 → 12,540 | promotion in progress | | 37 |
| `us-md-statutes` | 1,884 → 39,571 | promotion in progress | | 113 |
| `us-wv-code` | pending | | | |

`COUNT(DISTINCT stable_id) == COUNT(*)` and `COUNT(DISTINCT sha256) == COUNT(*)` hold for every
completed source (checklist A4 / A4b, scoped per source). `corpus-audit.mjs` reported **0 failing**
across the finished sources.

Status hygiene verified directly against `authority_sources`: every source is
`automation_status='candidate'`, `last_reviewed_at` is **null** on all of them, and `adapter` is
`archetype-runner`. Nothing self-certified.

### Four gate defects found by the anomaly channel, and what they cost

Every one of these was **our defect, not the publisher's**, and every one was found because an anomaly
was investigated instead of being reported as absence. Together they would have silently removed 1,163
genuine documents from a corpus that reported clean.

| where | documents wrongly rejected | cause | fix |
|---|---|---|---|
| `us-md-constitution` | 1 | Maryland renders 46 of 47 Declaration of Rights sections as section-sign + `47.` but renders Article 48 as section-sign + `Article 48.` | any-of gate accepting both renderings |
| `us-md-statutes` | 4 | The needle required a trailing period; Maryland omits it on some sections (`15-1628.2`, `15-1633.1`, `9-1602`, `14-301.1`) | any-of gate accepting `.`, space or tag boundary as the delimiter |
| `us-ak-statutes` | 202 (21% of the corpus) | The needle required a SECTION anchor; **repealed chapters have no sections**, only a chapter heading and a repeal notice such as *"Chapter 25. Veterinarians. [Repealed, sec. 10, ch. 59, SLA 2006; for current law see AS 03.05.013 and AS 08.98.]"* | gate on the chapter anchor; `min_bytes` 200 → 100 |
| `us-wv-code` | 953 (13% of everything attempted) | West Virginia addresses a lettered section **uppercase** in the URL (`/1-2-2A/`) but renders it **lowercase** in the body (section-sign + `1-2-2a.`) | case-folded gate |

The Alaska one is the most instructive: a repealed chapter is not noise. A user asking about AS 03.25
should be told it was repealed *and where the current law now sits*. Dropping those 202 would have been
a silent, confident answer of "nothing here."

All four were recovered with `--resume`, which re-fetches only the missing documents. Recovering 4
Maryland sections by re-crawling all 39,571 would have spent the publisher's bandwidth on our bug
(checklist E6).

### Two incidents, recorded rather than smoothed over

1. **A single transport timeout aborted a 31,300-document corpus.** The West Virginia run died at 6,547
   with `DOMException [TimeoutError]` on one fetch — one unreachable document destroying a whole run,
   the shape checklist E5 warns about. The VPS was carrying an **older build** of the runner than the
   repository; the repo build already had transient-retry and `--resume` for exactly this. I installed
   the newer build (with my gate on top) and resumed rather than restarting from zero.
2. **Two of my own runs overlapped on one publisher for about a minute.** At 08:05Z a recovery run for
   `us-ak-statutes` started while `us-ak-aac` was already crawling `akleg.gov`, because my wait-loop
   keyed on the **source id** rather than the **host**. That is precisely the E6 defect, committed by a
   single agent rather than two. Shortly afterwards two runs were SIGKILLed (exit 137) with several
   containers plus a large promotion in flight. The completion chain is therefore strictly sequential —
   one crawl and one promotion at a time — and the lesson for the lane notes is that **soft locks must
   be per publisher host, not per source id.**

---

## 8. Changes made outside the five states

Two shared files were changed, both **additively**, both syntax-checked, both backed up on the VPS
before installation, and neither edited while a run was executing:

- `scripts/claude/archetype-runner.mjs` — the templated semantic gate described in §3
  (`must_contain_all_template`, `must_contain_any_template`), identifier variables threaded into all
  five bulk call sites and both trap branches, and entity/dash normalisation. **Configs that set
  neither field behave exactly as before.**
- `scripts/claude/promote-staging.mjs` — thirteen `META` entries, one per source in this batch. No
  existing entry was altered.

Note for whoever maintains the VPS: `/opt/getech-claude/archetype-runner.mjs` was an **older build**
than `scripts/claude/archetype-runner.mjs` in the repository (26,108 vs 29,846 bytes — the VPS copy
lacks the transport-failure/resume work). I patched each independently rather than copying one over the
other, so no existing work was overwritten, but **the two remain out of sync and should be reconciled**.

## 9. Status hygiene

Every source in this batch is `automation_status = 'candidate'`. No ingester here writes `'cleared'`
and none writes `last_reviewed_at`. A crawl is not a review (checklist D2/D2b). The permission findings
above are recorded **so a human can review them**, never as a self-certification.

## 10. Operational note on pacing — worth carrying forward

Measured during these runs: the runner's `rate.concurrency` **multiplies** the request rate rather than
bounding it. `paced()` applies `min_interval_ms` per *batch*, not per request — all `concurrency`
promises read the same `lastHit` before any of them writes it, so a batch of N fires together every
interval. At `concurrency: 4, min_interval_ms: 250` the observed rate against `mgaleg.maryland.gov` and
`regs.maryland.gov` was **~16 requests/second, not the ~4/s I designed for**. No throttling was observed
on any host in this batch (throttle count zero everywhere), but **anyone tuning a config should read
`concurrency ÷ (min_interval_ms/1000)` as the ceiling, not `1 ÷ min_interval_ms`.** West Virginia ran at
~2.9/s under identical settings because it is latency-bound rather than pace-bound — which is also why
throughput must be judged end-to-end including backoff (checklist E4), never from the configured
interval.
