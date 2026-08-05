# California — State Primary Law Source Research

> ## ⚠️ SCOPE REVISED 2026-08-05 — read before using this file
>
> The project owner narrowed scope to **statutory law, regulations and statewide court rules**. Case law is served by CourtListener and is no longer part of this ingestion effort.
>
> **IN SCOPE (6):** constitution · codified statutes · session laws · administrative code · administrative register · statewide court rules
>
> **OUT OF SCOPE (3):** appellate opinions (case law) · Attorney General opinions · executive orders
>
> Out-of-scope sections below are **retained as reference research and must NOT be ingested.** They are left in place because they cost nothing to keep and record permission findings that would otherwise have to be re-derived. Verdicts and tallies in this file that predate the revision counted all nine categories — the authoritative post-revision tallies are in [source-matrix.md](source-matrix.md) and [HANDOFF.md](HANDOFF.md).
>
> **No artifacts were downloaded for any category, in scope or out.** There is nothing stored to delete.


**Research date:** 2026-08-05
**Researcher:** Claude (branch `claude/state-source-research`)
**Scope:** State-level primary law only. No ingestion performed. No production systems touched.
**Overall status:** **PARTIAL** — 3 categories unresolved (see [Blockers](#blockers)).

## Evidence conventions

Every claim below is tagged:

- **[S]** *Sourced* — stated on the cited official page; link given.
- **[T]** *Tested* — I observed it directly this session (HTTP status, robots.txt body, directory listing, PDF contents).
- **[I]** *Inferred* — my reasoning from [S]/[T] facts. Not authority. Must be re-verified before implementation.

No URL, coverage range, terms statement, or official name in this document was written from memory. Anything I could not fetch is recorded as unverified rather than filled in.

---

## Category 1 — State constitution

| Field | Value |
|---|---|
| Official publisher | Legislative Counsel of California, via California Legislative Information **[S]** |
| Official landing page | https://leginfo.legislature.ca.gov/faces/codes.xhtml |
| Artifact / bulk URL | https://downloads.leginfo.legislature.ca.gov/ — `pubinfo_2025.zip` (current session), `pubinfo_<Day>.zip` (incremental) |
| Format | ZIP → tab-delimited `.dat` + `.lob` text blobs + MySQL `.sql` loaders **[T]** |
| API | None. Bulk download only **[T]** |
| Current-through | `pubinfo_2025.zip` last modified **2026-08-02**; `pubinfo_Tue.zip` **2026-08-04** **[T]** |
| Historical coverage | Annual archives `pubinfo_1989.zip` … `pubinfo_2025.zip`, odd years = two-year sessions **[T]** |
| Update frequency | Daily incremental (`pubinfo_Mon..Sat.zip`); full session file refreshed periodically **[T]** |
| Pagination / discovery | Apache directory index at the downloads root; filenames are deterministic **[T]** |
| Robots.txt | `downloads.leginfo.legislature.ca.gov/robots.txt` → **HTTP 404, no robots file, no restriction** **[T]** |
| Auth / API key | None **[T]** |
| Attribution | See licensing note below |
| Permission status | **CLEARED** |

**Critical distinction [T]:** the Constitution and code text live in the `CODES_TBL`, `LAW_TOC_TBL`, `LAW_TOC_SECTIONS_TBL` and `LAW_SECTION_TBL` tables. The official README states `pubinfo_daily_*.zip` contains *"all current session data **except Code tables**"* — so **the daily-full files do not carry statute or constitution text**. Codified law must come from `pubinfo_<yyyy>.zip` plus the `pubinfo_<Day>.zip` incrementals.
Source: [pubinfo_Readme.pdf](https://downloads.leginfo.legislature.ca.gov/pubinfo_Readme.pdf), pages 1–2, read directly this session.

**Licensing [S]:** the leginfo home page states the information described in Government Code § 10248(a) *"is within the public domain and the State of California retains no copyright"* — [leginfo.legislature.ca.gov](https://leginfo.legislature.ca.gov/faces/home.xhtml).

**Robots conflict [T] — important.** The *HTML* site is fully closed to crawlers:

```
User-agent: *
Disallow: /

Disallow: /billPdf.xhtml$
Disallow: /billAnalysisClient.xhtml$

Crawl-Delay: 10

Sitemap: https://leginfo.legislature.ca.gov/sitemap.xml
```
(verbatim, https://leginfo.legislature.ca.gov/robots.txt, fetched 2026-08-05)

**[I]** Therefore scraping `leginfo.legislature.ca.gov` HTML is out of bounds, while the separate `downloads.` host — which is the state's own published bulk-distribution channel and serves no robots.txt — is the correct and only defensible ingestion path.

---

## Category 2 — Codified statutes (California Codes)

Same publisher, same artifact, same permission status as Category 1 — the 29 California codes ship in the identical `pubinfo` bundle.

| Field | Value |
|---|---|
| Official landing page | https://leginfo.legislature.ca.gov/faces/codes.xhtml |
| Artifact URL | https://downloads.leginfo.legislature.ca.gov/pubinfo_2025.zip |
| Stable identifiers | Code abbreviation + section number; `LAW_SECTION_TBL` carries section IDs **[T]** |
| Expected artifact count | **Do not fix a count.** 1 current-session ZIP + 6 weekday incrementals + 19 historical session ZIPs observed 2026-08-05 **[T]** |
| Completeness check | Reconcile `LAW_TOC_SECTIONS_TBL` (table of contents) against `LAW_SECTION_TBL` rows — every TOC entry must resolve to a section row and a `.lob` blob **[I]** |
| Version signals | Directory listing exposes per-file Last-Modified dates **[T]**. HTTP `ETag`/`Last-Modified` headers **not probed** — verify at implementation |
| Permission status | **CLEARED** |

---

## Category 3 — Session laws (Statutes of California)

| Field | Value |
|---|---|
| Official publisher | Legislative Counsel / California Legislature |
| Landing page | https://leginfo.legislature.ca.gov/faces/billSearchClient.xhtml |
| Artifact | Chaptered bill versions inside `pubinfo_<yyyy>.zip` (`BILL_TBL`, `BILL_VERSION_TBL`, `BILL_VERSION_TBL_1.lob`) **[T]** |
| Historical coverage | 1989–present in bulk **[T]**. Pre-1999 measures directed to the legacy site http://leginfo.ca.gov **[S]** |
| Completeness check | Chapter numbers are a dense sequence per calendar year — detect gaps by chapter number, not by count **[I]** |
| Permission status | **CLEARED** for chaptered-bill text; **NEEDS-CONFIRMATION** for the bound *Statutes of California* volumes |

**Known omission [I]:** chaptered bill text is not identical to the published bound *Statutes of California*. Front matter, resolutions and chapter-level pagination differ. If the product must cite session-law pagination, a separate source is required. Not resolved this session.

**Known omission [S]:** pre-1989 session data is not in the bulk archive; the earliest file is `pubinfo_1989.zip` **[T]**.

---

## Category 4 — Administrative code (California Code of Regulations) 🚫

| Field | Value |
|---|---|
| Official publisher | Office of Administrative Law (OAL), per Government Code § 11344 **[S]** |
| Official landing page | https://oal.ca.gov/publications/ccr/ |
| Official online artifact | `https://govt.westlaw.com/calregs/Index?transitionType=Default&contextData=%28sc.Default%29` **[S]** |
| Vendor involvement | **Yes — decisive.** OAL contracts with **Barclays, a Thomson-Reuters division**, to provide the free online version **[S]** |
| Update frequency | *"OAL updates the official hard-copy and online versions of the code once weekly"* **[S]** |
| Bulk / API | **None offered** **[T]** |
| Robots.txt | `govt.westlaw.com/robots.txt` → **HTTP 403**, served a Cloudflare managed bot challenge (`cf_chl_opt`, "Enable JavaScript and cookies to continue") **[T]** |
| Permission status | **WITHHOLD** |

**Evidence for WITHHOLD:**
1. The only official electronic CCR is hosted on a Thomson Reuters commercial platform **[S]** — using it as canonical would violate the project constraint against commercial aggregators as canonical source.
2. That platform actively blocks automated clients: robots.txt itself returns 403 behind a Cloudflare interstitial **[T]**. Automated retrieval is technically refused, not merely discouraged.
3. OAL disclaims all other copies: it *"cannot verify the authenticity of regulations downloaded from websites other than"* the Westlaw site **[S]** — so no third-party mirror can be treated as authoritative either.

**[I]** California has **no state-operated, machine-retrievable CCR**. This is a genuine structural blocker, not a research gap. Resolution requires human contact with OAL (see [HANDOFF](HANDOFF.md)) to ask whether OAL will supply an XML/bulk extract directly, or whether per-agency regulation text plus the Notice Register can be assembled into a defensible substitute. Do not proceed on CCR without that answer.

---

## Category 5 — Administrative register (California Regulatory Notice Register, "Z Register")

| Field | Value |
|---|---|
| Official publisher | Office of Administrative Law **[S]** |
| Landing page | https://oal.ca.gov/publications/notice_register/ |
| Archive index | https://oal.ca.gov/california_regulatory_notice_online/ |
| Format | PDF **[S]** |
| Update frequency | **Weekly, published every Friday** **[S]** |
| Historical coverage | Archive index lists **2018 through 2026**, organised by year and month **[S]** |
| URL pattern | `https://oal.ca.gov/<month>-<year>-california-regulatory-notice-registers/` — e.g. `https://oal.ca.gov/may-2025-california-regulatory-notice-registers/` **[S]** |
| Robots.txt | Allows everything except `/wp-admin/` **[T]** — see below |
| Auth | None |
| Permission status | **CLEARED** |

Verbatim robots.txt (https://oal.ca.gov/robots.txt, fetched 2026-08-05) **[T]**:
```
User-agent: *
Disallow: /wp-admin/
Allow: /wp-admin/admin-ajax.php

Sitemap: https://oal.ca.gov/sitemap.xml
Sitemap: https://oal.ca.gov/sitemap.html
```

**Open-ended series handling.** Do **not** assert an expected issue count. The Z Register is issue-numbered per year (`Register YYYY, No. NN-Z`).
- **Gap detection:** issues are sequential within a calendar year and published every Friday. Enumerate expected Fridays for the year, match each to a retrieved issue number, and flag any Friday with no issue *and* any break in the `No. NN-Z` sequence. Two independent checks, neither circular.
- **Freshness deadline:** a new issue must appear by **the Tuesday following its Friday publication date**; absence past that is a fetch failure, not a publication gap. **[I]**, derived from the stated weekly Friday cadence **[S]**.

**Known omission [S]:** pre-2018 issues are not in the online archive. OAL states missing PDFs *can be requested* from the office — i.e. manual, not automatable.

---

## Category 6 — Statewide court rules (California Rules of Court)

| Field | Value |
|---|---|
| Official publisher | Judicial Council of California **[S]** |
| Landing page | https://courts.ca.gov/forms-rules/rules-court |
| Artifact URL pattern | `https://courts.ca.gov/cms/rules/index/<title-word>` and `https://courts.ca.gov/cms/rules/index/<title-word>/rule<N>_<M>` — e.g. https://courts.ca.gov/cms/rules/index/ten/rule10_1 **[S]** |
| Amendment feed | https://courts.ca.gov/forms-rules/rules-court/new-amended-rules **[S]** |
| Format | HTML **[S]** |
| Structure | Ten titles; Title One (all courts) through Title Ten (judicial administration) **[S]** |
| Update cycle | Amendments adopted on a recurring cycle — the site records Judicial Council adoption 2026-04-24 (effective 2026-05-01) and Supreme Court adoption 2026-03-18 (effective 2026-06-01) **[S]** |
| Robots.txt | Standard Drupal profile. `/cms/rules/` is **not** disallowed **[T]** |
| Permission status | **CLEARED** |

Disallowed paths that matter **[T]**: `/core/`, `/profiles/`, `/admin/`, `/search/`, `/cjer`, `/search*search=*`, `/search*search_api_fulltext=*`, `/*f%5B0%5D*`.
**[I]** Consequence: the rules tree must be walked via the `/cms/rules/index/...` hierarchy and `https://courts.ca.gov/sitemap.xml` — **never** via the site's faceted search or `/search`, both of which are explicitly disallowed.

**Completeness check [I]:** each title's index page enumerates its rules; assert every enumerated rule number resolves to a rule page. Cross-check the total against the "new & amended rules" page so that newly adopted rules are not silently missed.

**Currency caveat [S]:** search results describe the rules as current as of 2025-07-01 while also listing 2026 amendments — I did not reconcile these two statements and did not verify a single authoritative "current through" date on the rules landing page. Treat the current-through date as **unverified**; confirm before ingestion.

---

## Category 7 — Governor's executive orders

| Field | Value |
|---|---|
| Official publisher | Office of the Governor **[S]** |
| Current governor | **Gavin Newsom** — confirmed on the live site 2026-08-05 **[S]**, not from memory |
| Landing page | https://www.gov.ca.gov/category/executive-orders/ |
| Pagination | WordPress category paging: `https://www.gov.ca.gov/category/executive-orders/page/2/`, "« Older Entries" **[S]** |
| Format | HTML posts, generally linking a signed PDF **[I]** — PDF pattern not verified this session |
| Recent items observed | 2026-07-20 (sex trafficking), 2026-05-21 (AI disruption preparedness), 2026-03-30 (AI protections) **[S]** |
| Robots.txt | Allows all but `/wp-admin/` **[T]** |
| Permission status | **CLEARED** for the current administration; **NEEDS-CONFIRMATION** for historical |

Verbatim robots.txt (https://www.gov.ca.gov/robots.txt, 2026-08-05) **[T]**: identical in form to oal.ca.gov above — `Disallow: /wp-admin/` only, plus two sitemaps.

**Historical coverage — separate official sources found [S]:**
- Archived governor sites: https://archive.gov.ca.gov/ — e.g. Gov. Edmund G. Brown Jr. EOs at `https://archive.gov.ca.gov/archive/gov39/executive-orders/` with per-order pages such as `https://archive.gov.ca.gov/archive/gov39/2019/01/04/executive-order-b-62-18/index.html`
- California State Library EO/proclamation database: https://www.library.ca.gov/government-publications/executive-orders/ — reported to cover every governor since 1850, with recent documents added *within two months* of issuance
- California State Archives (Secretary of State): https://www.sos.ca.gov/archives/collections/governor — holds signed originals; indexes proclamations from 1849 and executive orders from 1947

**[T]** `https://www.library.ca.gov/government-publications/executive-orders/` returned **HTTP 403** to my fetch. Its coverage claims above come from search-result summaries, **not** from the page itself — they are unverified and must be confirmed by a human or a browser session before being relied on.

**Open-ended series handling.** Newsom-era orders use the `N-<seq>-<yy>` form; prior administrations used other prefixes (e.g. `B-62-18` **[S]**). **Do not assume a fixed count.**
- **Gap detection:** parse the sequence integer out of each order number and require a dense run within each administration's prefix. A missing integer is a retrieval gap to investigate — never silently skipped.
- **Freshness deadline:** executive orders are irregular. **[I]** Set the deadline on *checking*, not on publication: re-poll page 1 of the category feed at least every 24 h, and alert if the newest item's date exceeds 45 days, which signals a broken feed rather than a quiet governor.

---

## Category 8 — Attorney General opinions ⚠️

| Field | Value |
|---|---|
| Official publisher | California Department of Justice, Office of the Attorney General |
| Landing page | https://oag.ca.gov/opinions |
| Reachability | **Not retrievable from this research environment** |
| Permission status | **NEEDS-CONFIRMATION** |

**Tested [T], twice, two different clients:**
- `WebFetch https://oag.ca.gov/opinions` → `connect ECONNREFUSED 167.10.5.181:443`
- `curl https://oag.ca.gov/robots.txt` → exit with HTTP code `000` (no response)
- `curl https://www.oag.ca.gov/robots.txt` → HTTP code `000`
- DNS resolves correctly: `oag.ca.gov → 167.10.5.181` **[T]**

**[I]** DNS succeeds while TCP/443 is refused, which points to network-level filtering of this environment's egress (datacenter/IP-range blocking) rather than the site being down. That is a hypothesis, not a finding.

**Nothing about California AG opinions is recorded in this document** — no numbering scheme, no coverage range, no formats, no robots policy — because I could not fetch the source and will not supply those details from memory. This category is unresolved and is one of California's three blockers.

**Required next step:** re-attempt from a normal residential/browser context, then record publisher, opinion numbering (volume/number), coverage years, formats and robots.txt. If the block persists, contact the AG's office.

---

## Category 9 — Supreme Court and Court of Appeal opinions

| Field | Value |
|---|---|
| Official publisher (slip) | Judicial Council of California / California Courts **[S]** |
| Official publisher (bound) | **LexisNexis**, under contract supervised by the Supreme Court **[S]** — vendor involvement |
| Slip opinion landing page | https://courts.ca.gov/opinions/publishedcitable-opinions |
| Unpublished opinions | https://courts.ca.gov/opinions/unpublishednon-citable-opinions **[S]** |
| Artifact URL pattern | `https://www.courts.ca.gov/opinions/documents/<CASE_NUMBER>.PDF`; also `https://courts.ca.gov/opinion/published/<date>/<case_number>` **[S]** |
| Retention window | *"Slip opinions from the last 120 days are posted together on this page"* **[S]** |
| Older opinions | Case Information System — https://appellatecases.courtinfo.ca.gov/ — and `/opinions/published-opinions-older-120-days` **[S]** |
| Ordering | By date descending, then court **[S]** |
| Robots.txt | `/opinions` is not disallowed; `/search/` and faceted search are **[T]** |
| Permission status | **CLEARED** for the rolling 120-day slip window; **NEEDS-CONFIRMATION** for the historical corpus |

**Publication status rule [S]:** published Court of Appeal opinions must meet California Rules of Court, rule 8.1105; unpublished opinions *"generally cannot be cited or relied upon in other cases."* Any ingestion must carry the published/unpublished flag as first-class metadata — mixing them is a correctness bug with legal consequences, not a cosmetic one.

**The historical problem [S]/[I]:** the free official channel is a 120-day rolling window. The complete citable corpus back to 1850 is the *Official Reports*, published by LexisNexis under contract. **[I]** So California's slip-opinion feed alone cannot produce a complete case-law corpus, and the complete corpus routes through a commercial publisher — the same constraint conflict as the CCR. Whether `appellatecases.courtinfo.ca.gov` permits systematic retrieval was **not tested** (its robots.txt was not fetched); that is a required next step.

**Open-ended series handling.**
- **Gap detection:** slip opinions are not sequentially numbered, so sequence checks do not apply. Instead reconcile per *court-day*: for every court day in the 120-day window, the daily filing list must match retrieved documents one-to-one. A court day with zero retrieved documents and a non-empty list is a gap.
- **Freshness deadline:** California posts opinions on filing days. **[I]** Alert if no new opinion has been retrieved across **3 consecutive business days**, which exceeds any normal court recess pattern for a statewide system of this size.

---

## Blockers

| # | Category | Status | Blocker |
|---|---|---|---|
| 1 | Administrative code (CCR) | **WITHHOLD** | Only official electronic CCR is on Thomson Reuters/Barclays' Westlaw platform **[S]**, which serves HTTP 403 + Cloudflare bot challenge even to `robots.txt` **[T]**. No state-run bulk or API exists. Needs OAL contact. |
| 2 | Attorney General opinions | **NEEDS-CONFIRMATION** | `oag.ca.gov` refuses TCP/443 from this environment on every attempt **[T]**; no source detail could be verified. Needs re-attempt from a different network. |
| 3 | Appellate opinions (historical) | **NEEDS-CONFIRMATION** | Free official feed is a 120-day rolling window **[S]**; the complete Official Reports corpus is LexisNexis-published **[S]**. `appellatecases.courtinfo.ca.gov` retrieval policy untested. |

Secondary unverified items: Rules of Court current-through date; State Library EO database coverage (403); bound *Statutes of California* pagination; ETag/Last-Modified headers on the leginfo downloads host.

---

## Verdict

**PARTIAL.**

Six of nine categories have an official publisher, a defensible automated retrieval method, a non-circular completeness check and a currency policy. Three do not. Two of the three failures are structural — California routes its regulations and its complete case law through commercial publishers — so they will not be resolved by more browsing alone.

California is **not** READY-FOR-IMPLEMENTATION, and specifically must not be described as complete on the strength of having excellent statute coverage. The `pubinfo` bulk feed is genuinely first-rate; that fact says nothing about the CCR.

**Best first ingestion source:** `https://downloads.leginfo.legislature.ca.gov/pubinfo_2025.zip` — public-domain by statute **[S]**, no robots restriction on the host **[T]**, no auth **[T]**, deterministic filenames, and it delivers constitution + all 29 codes + bill/session data in one artifact.

**Recommended rate limits [I]:** the downloads host publishes no crawl-delay, but the artifacts are 1 GB-scale. Sequential, concurrency **1**, one full-session fetch per day maximum, conditional requests via `If-Modified-Since` once header support is verified. For `oal.ca.gov` and `courts.ca.gov` (WordPress/Drupal, no stated crawl-delay): concurrency **2**, ~1 request/second. For `leginfo.legislature.ca.gov` HTML: **do not fetch at all** — `Disallow: /` **[T]**.
