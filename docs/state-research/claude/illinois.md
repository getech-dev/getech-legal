# Illinois — State Primary Law Source Research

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
**Researcher:** Claude (branch `claude/state-source-research-fl-il-pa`)
**Overall status:** **PARTIAL** — 5 of 9 categories unresolved, all five because their host refused connections from this environment.

Evidence tags **[S]** / **[T]** / **[I]** as defined in [california.md](california.md).

> **Coverage warning, stated up front.** The Illinois General Assembly's site (`ilga.gov`) carries the constitution, the compiled statutes, the administrative code and the public acts — **four of the nine categories in one host** — and it refused connections on every attempt from both egress paths. Illinois is therefore the *least* complete state in this study, and the gap is concentrated rather than scattered. What follows is genuinely resolved for four categories and genuinely empty for five. I have not padded the empty ones.

---

## The blocked host

**Tested [T], 2026-08-05, both egress paths:**

| Target | Client | Result |
|---|---|---|
| `https://www.ilga.gov/robots.txt` | curl (your IP) | code `000` |
| `https://ilga.gov/robots.txt` | curl (your IP) | code `000` |
| `https://www.ilga.gov/legislation/ilcs/ilcs.asp` | WebFetch (remote) | `ECONNREFUSED 12.43.67.2:443` |
| `https://www.ilsos.gov/robots.txt` | curl (your IP) | **Access Denied** page, ref `#18.45f3d317.1785942954.90f28ef8` |

`ilsos.gov` returned a WAF denial rather than a timeout — a different failure mode from `ilga.gov`, and one that names a reference id you could quote to the Secretary of State if you contact them.

**Consequently unrecorded:** Illinois constitution, Illinois Compiled Statutes (ILCS), Illinois Administrative Code (JCAR), Illinois Public Acts, Illinois Register. No publishers confirmed, no current-through dates, no URL patterns, no formats, no terms. **Nothing in those five categories is written from memory.**

Codex's existing matrix lists `https://www.ilga.gov/legislation/ilcs/ilcs.asp` and `https://www.ilga.gov/commission/jcar/admincode/titles.html` as the Illinois entry points at `WITHHOLD; candidate` **[S]**. Those remain the candidates to verify; I could not reach either to confirm.

---

## Category 6 — Statewide court rules ✅

| Field | Value |
|---|---|
| Official publisher | Supreme Court of Illinois / Illinois Courts **[I]** |
| Landing page | https://www.illinoiscourts.gov/rules-law/supreme-court-rules **[T]** |
| Article-level pattern | `https://www.illinoiscourts.gov/rules/supreme-court-rules?a=<article>` — article is a lowercase Roman numeral, observed `a=viii` and `a=xi` **[T]** |
| Related | `/courts/appellate-court/appellate-court-local-rules/`, `/rules-law/ipi-jury-instructions/` **[T]** |
| Format | HTML **[T]** |
| Auth | None **[T]** |
| Permission status | **CLEARED** |

**Robots.txt, verbatim wildcard group [T]:**
```
User-agent: *
Allow: /
Disallow: /antilles/
Disallow: /App_Code/
Disallow: /Bin/
```
Followed by explicit `Allow: /` groups for `Googlebot`, `Googlebot-Image`, `Googlebot-Mobile`, `Mediapartners-Google`, `Adsbot-Google`. **[I]** Illinois takes the opposite posture to Florida — a permissive wildcard, with exclusions limited to ASP.NET framework directories that contain no law. This is a clean grant.

**Completeness method [I], non-circular:** enumerate articles from the rules landing page, then assert every article in that enumeration resolves via `?a=<numeral>`. Cross-check separately against `/courts/supreme-court/orders-and-announcements/`, which publishes rule amendments independently of the rules tree — a rule amended there but absent from the tree is a staleness bug.

**Freshness [I]:** poll the orders-and-announcements feed weekly; re-walk the rules tree after any announced amendment effective date.

---

## Category 9 — Supreme Court and Appellate Court opinions ✅

| Field | Value |
|---|---|
| Official publisher | Illinois Courts **[T]** |
| Landing page | https://www.illinoiscourts.gov/top-level-opinions/ **[T]** |
| Courts covered | **Supreme Court** and **Appellate Court**, both listed on that page **[T]** |
| Advance notice | `/courts/supreme-court/anticipated-opinions/` — a published list of opinions expected to be filed **[T]** |
| Format | Not verified (listing page read; documents not fetched) |
| Robots.txt | Same permissive wildcard as Category 6 **[T]** |
| Permission status | **CLEARED** |

**[I] The anticipated-opinions page is unusually valuable and I want to flag it explicitly.** Most states give you no way to know what *should* arrive. Illinois publishes the expected filings in advance, which converts opinion completeness from "did we get everything?" (unanswerable) into "did every anticipated opinion arrive?" (checkable, and sourced from a page independent of the opinions listing). Build the completeness check on that page. This is the single best completeness signal found in any of the five states.

**Not recorded:** citation format, file formats, retention window, archive depth, pagination. I read the listing but did not fetch opinion documents.

**Freshness deadline [I]:** reconcile against the anticipated-opinions list; alert when an anticipated opinion's expected date passes by more than 3 business days with no retrieved document.

---

## Category 7 — Governor's executive orders ✅

| Field | Value |
|---|---|
| Official publisher | Office of the Governor of Illinois |
| Landing page | https://www.illinois.gov/government/executive-orders.html **[T]** |
| Numbering | `YYYY-NN` — observed `2003-01`, `2003-10`, `2010-10` **[T]** |
| Coverage observed | Year links from **2002** through the present appear in the index **[T]** |
| Format | Not verified |
| Robots.txt | `www.illinois.gov` → `User-agent: *` / `Allow: /`, nothing else **[T]**. `gov.illinois.gov` → identical **[T]** |
| Auth | None |
| Permission status | **CLEARED** |

**Open-ended series handling [I]:** `YYYY-NN` is a dense per-year sequence — assert `1..max` per year, flag missing integers as retrieval failures. Freshness: executive orders are irregular; re-poll the current year's index every 24 h and alert if the index page itself stops responding rather than if no new order appears.

**Not recorded:** current Governor, document formats, whether orders link signed PDFs. I did not fetch an individual order.

---

## Category 8 — Attorney General opinions ⚠️

| Field | Value |
|---|---|
| Official publisher | Office of the Attorney General of Illinois |
| Landing page | https://illinoisattorneygeneral.gov/ |
| Robots.txt | **No robots.txt exists** — the host returned an HTML page (a `<!doctype html>` document with a UserWay accessibility widget) instead of a text file **[T]** |
| Permission status | **NEEDS-CONFIRMATION** |

**[I]** Absence of a robots.txt is not a prohibition, so nothing bars retrieval on robots grounds. But I did not fetch the opinions section, so numbering, coverage years, formats and pagination are **unrecorded**. The permission picture is clear; the source picture is empty. Low-effort follow-up.

---

## Blockers

| # | Categories | Status | Blocker |
|---|---|---|---|
| 1 | Constitution, statutes (ILCS), administrative code (JCAR), public acts | **NEEDS-CONFIRMATION** | `ilga.gov` refuses TCP/443 from your IP (`000`) and from the remote fetcher (`ECONNREFUSED 12.43.67.2`) **[T]**. Four categories, one host. |
| 2 | Administrative register (Illinois Register) | **NEEDS-CONFIRMATION** | `ilsos.gov` returns a WAF **Access Denied**, ref `#18.45f3d317.1785942954.90f28ef8` **[T]**. |
| 3 | Attorney General opinions | **NEEDS-CONFIRMATION** | Host reachable and unrestricted, but opinions section not fetched. Source detail empty. |

---

## Verdict

**PARTIAL.**

Four categories are cleanly resolved with permissive robots and workable URL patterns — court rules, opinions, executive orders, and (on permission grounds) AG opinions. Illinois also contributes the best completeness primitive found anywhere in this study: the **anticipated-opinions list**, which lets opinion coverage be verified against an independently-published expectation rather than against itself.

Five categories are empty because one host would not answer. **[I]** That is very likely an environment/egress problem rather than a source deficiency — `ilga.gov` is a long-standing public site — but I cannot demonstrate that from here, so I record it as unresolved rather than assuming it away.

Illinois is **not** READY-FOR-IMPLEMENTATION.

**Best first ingestion source:** `https://www.illinoiscourts.gov/top-level-opinions/`, paired with `/courts/supreme-court/anticipated-opinions/` as the completeness oracle.

**Recommended rate limits [I]:** no crawl-delay is published on any reachable Illinois host, so apply a conservative default — `illinoiscourts.gov` and `www.illinois.gov` at concurrency **2**, ~1 req/s, honest User-Agent. Re-test `ilga.gov` and `ilsos.gov` from the production egress before assuming they are unreachable there too.
