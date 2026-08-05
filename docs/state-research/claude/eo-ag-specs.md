# Executive-order & AG-opinion source specs (new categories 5 & 6)

**Date:** 2026-08-05 · **Scope change:** owner expanded to SIX categories for all 51 states — added **executive orders** and **attorney-general opinions** (still excluding judicial case law → CourtListener). EO/AG are **numbered series**, so completeness = a contiguous-sequence check on the numbering scheme (like DE register = 350 = months elapsed).

Verified read-only from the VPS. Bar: document-level fetch + fake trap test before promotion.

## PRIORITY — Delaware & Texas (states the ingestion session is actively building)

**Status: 3 of 4 fully build-ready** (TX AG ✅, DE AG ✅, DE EO ✅). Remaining: TX EO individual-doc pattern.

### Texas — AG opinions ✅ CONFIRMED
- Publisher: Office of the Attorney General of Texas
- Index: `texasattorneygeneral.gov/opinions` (also `/opinions/paxton`) — 200
- **Document pattern:** `texasattorneygeneral.gov/sites/default/files/opinion-files/opinion/<YYYY>/<prefix>-<NNNN>.pdf`
- **Trap test:** `kp-0470.pdf` → 200, %PDF, 217,455 b; `kp-9999.pdf` → 404 ✅
- **Numbering:** AG-initials prefix + 4-digit seq per administration — **KP-**#### (Paxton), prior: GA-, JC-, DM-, GP-, JM-, WW-, MW-, H-, C-, JH-, M-, V- … Also legacy request/"RQ-" letters.
- **Completeness:** contiguous `<prefix>-<NNNN>` sequence within each administration; cross-check the /opinions index list per year.
- Robots note (from earlier): honest UA required, `ClaudeBot` is name-blocked, only stated crawl-delay in the file is 40 s — pace at ≤1 req/40 s.

### Delaware — AG opinions ✅ FULLY CONFIRMED (fetch+trap)
- Publisher: Delaware Department of Justice
- Index: `attorneygeneral.delaware.gov/opinions/` — 200
- **Document pattern:** WordPress date-slug posts — `attorneygeneral.delaware.gov/<YYYY>/<MM>/<DD>/<slug>/` where slug begins `<YY>-ib<NN>-...` (FOIA "informal brief" opinions) — e.g. `26-ib08`, `26-ib09`, `26-ib10`
- **Numbering:** `<YY>-IB<NN>` per year (plus other opinion series); "Opinion No. 25-…" appears in listings
- **Completeness:** contiguous IB-number sequence per year; the /opinions/ listing + year archives enumerate them
- **Trap test:** real `26-ib08` post → 200, 95,654 b; fabricated date `2099/01/01/99-ib99` → 404 ✅

### Texas — Executive Orders ✅ index reachable (was dead from home IP)
- Publisher: Office of the Governor of Texas · Index: `gov.texas.gov/organization/orders` — 200, 100 KB (VPS clears the home-IP block)
- **Numbering:** `GA-NN` (Abbott), prior `RP-` (Perry), `GWB-` (Bush) — sequential per governor
- **Document pattern:** STILL OPEN — the orders index routes to news/press posts (e.g. proclamations pages), not a clean per-EO doc URL. TX governor site publishes EOs as news posts; needs the post/PDF pattern mapped. Only remaining gap in the DE/TX EO+AG set.
- **Completeness:** contiguous GA-NN sequence

### Delaware — Executive Orders ✅ FULLY CONFIRMED
- Publisher: Office of the Governor of Delaware · Index: `governor.delaware.gov/executive-orders/` — 200; filterable `?approved-year=<YYYY>`
- **Document pattern:** `governor.delaware.gov/executive-orders/executive-order-<N>/` — confirmed `executive-order-1/`, `-10/`, `-11/` (my earlier `/eo10/` guess was the wrong slug)
- **Numbering:** sequential integer per governor
- **Completeness:** contiguous EO-number sequence per governor

## Method to apply to ALL 51 states (EO + AG)
1. EO source = governor's site; AG-opinion source = state AG/DOJ site. Both are frequently the worst-behaved hosts (SPA portals, Cloudflare, JS search). Run document-level fetch + trap test; do not promote off a landing signal.
2. Capture: publisher, official URL, document URL pattern, **numbering scheme + known first/last**, inventory-derivation (sequence check), trap test.
3. Active bot-challenge on an AG/EO host = HARD LINE (flag blocked, don't defeat), per the owner's standing rule.
