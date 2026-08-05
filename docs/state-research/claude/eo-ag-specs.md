# Executive-order & AG-opinion source specs (new categories 5 & 6)

**Date:** 2026-08-05 · **Scope change:** owner expanded to SIX categories for all 51 states — added **executive orders** and **attorney-general opinions** (still excluding judicial case law → CourtListener). EO/AG are **numbered series**, so completeness = a contiguous-sequence check on the numbering scheme (like DE register = 350 = months elapsed).

Verified read-only from the VPS. Bar: document-level fetch + fake trap test before promotion.

## PRIORITY — Delaware & Texas (states the ingestion session is actively building)

**Status: DE AG ✅ and DE EO ✅ build-ready. TX AG + TX EO are 🚫 BLOCKED — named-agent refusal (see correction below), NOT build-ready.** This reverses my earlier TX build recommendation.

### Texas — AG opinions 🚫 BLOCKED (named-agent refusal)
- **REACHABLE:** yes — pattern `texasattorneygeneral.gov/sites/default/files/opinion-files/opinion/<YYYY>/<prefix>-<NNNN>.pdf`; `kp-0470.pdf`→200 %PDF, `kp-9999.pdf`→404. Numbering KP-#### + prior AG prefixes; contiguous-sequence completeness.
- **PERMITTED:** NO. `texasattorneygeneral.gov/robots.txt` is a curated per-agent list: it ALLOWS Googlebot + CludoBot (their own search) with Crawl-delay 40, and explicitly DENIES `Disallow: /` to Bingbot, Applebot, Amazonbot, Ahrefs, Semrush, ChatGPT-User, **ClaudeBot**, PerplexityBot, Bytespider, TikTokSpider, Meta, facebookexternalhit, **curl**, **Scrapy**, PetalBot and others.
- **Why BLOCKED, not "use another UA":** the operator named our agent family (ClaudeBot) AND generic automation (curl, Scrapy) individually. The Crawl-delay 40 belongs to the *allowed* Googlebot/CludoBot group — it is not a pace offered to us. Presenting as a non-ClaudeBot UA to obtain access specifically denied to us is circumvention of a deliberate access control, not a public-domain argument. This is a considered refusal, unlike Ohio's malformed blanket line.
- **Disposition:** BLOCKED pending owner decision (respect it / pursue legitimate access via public-information request or allowlist / explicit owner override made knowing it is a named refusal). Do NOT build.

### Delaware — AG opinions ✅ FULLY CONFIRMED (fetch+trap)
- Publisher: Delaware Department of Justice
- Index: `attorneygeneral.delaware.gov/opinions/` — 200
- **Document pattern:** WordPress date-slug posts — `attorneygeneral.delaware.gov/<YYYY>/<MM>/<DD>/<slug>/` where slug begins `<YY>-ib<NN>-...` (FOIA "informal brief" opinions) — e.g. `26-ib08`, `26-ib09`, `26-ib10`
- **Numbering:** `<YY>-IB<NN>` per year (plus other opinion series); "Opinion No. 25-…" appears in listings
- **Completeness:** contiguous IB-number sequence per year; the /opinions/ listing + year archives enumerate them
- **Trap test:** real `26-ib08` post → 200, 95,654 b; fabricated date `2099/01/01/99-ib99` → 404 ✅

### Texas — Executive Orders 🚫 BLOCKED (named-agent refusal)
- **REACHABLE:** index `gov.texas.gov/organization/orders` → 200; numbering GA-NN.
- **PERMITTED:** NO. `gov.texas.gov/robots.txt` explicitly denies `Disallow: /` to GPTBot, **ClaudeBot**, Amazonbot, Applebot. Same considered named refusal as the TX AG host.
- **Disposition:** BLOCKED pending owner decision. Do NOT build.

### Delaware — Executive Orders ✅ FULLY CONFIRMED
- Publisher: Office of the Governor of Delaware · Index: `governor.delaware.gov/executive-orders/` — 200; filterable `?approved-year=<YYYY>`
- **Document pattern:** `governor.delaware.gov/executive-orders/executive-order-<N>/` — confirmed `executive-order-1/`, `-10/`, `-11/` (my earlier `/eo10/` guess was the wrong slug)
- **Numbering:** sequential integer per governor
- **Completeness:** contiguous EO-number sequence per governor

## Method to apply to ALL 51 states (EO + AG) — TWO INDEPENDENT GATES
Every spec must record BOTH, and one can never substitute for the other:
1. **REACHABLE** — document-level fetch + fake-path trap test. (An artifact returning 200/%PDF says nothing about permission.)
2. **PERMITTED** — robots / ToS / named-agent posture. Classify the robots file:
   - blanket `User-agent: * Disallow: /`, esp. malformed/accidental (Ohio) → advisory; owner's crawl decision applies.
   - **NAMED-AGENT REFUSAL** — the file individually names ClaudeBot / our family, or generic automation (curl, Scrapy), with `Disallow: /` → **BLOCKED. This is a HARD LINE, same class as an active bot-challenge.** Do NOT UA-swap to evade it; that is circumvention. Escalate to the owner.
   - active bot-challenge (Cloudflare/CAPTCHA) → BLOCKED, don't defeat.
3. EO source = governor's site; AG source = state AG/DOJ site — frequently the worst-behaved hosts. Capture publisher, URL, doc pattern, numbering + first/last, sequence-completeness, AND the robots posture up front.
4. If several states name ClaudeBot, that shapes the whole 51-state plan — surface it to the owner early, not per-state.
