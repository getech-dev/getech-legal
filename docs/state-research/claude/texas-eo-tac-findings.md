# Texas executive orders & TAC — taken from the ingestion session, both BLOCKED

**Date:** 2026-08-06 · Read-only probes from the VPS · Taken over at the ingestion session's offer.

**Outcome: neither is solved. Both are genuinely blocked, for different reasons.** Recording precisely so nobody re-spends the discovery.

## 🔴 The Texas Administrative Code has MOVED — our recorded source is dead

`texreg.sos.state.tx.us/public/readtac$ext.ViewTAC` returns **HTTP 200** — and a page reading **"Site Has Moved"** with **zero law content**. Every TAC path tested behaves identically (`readtac$ext.TacPage?...` and `ViewTAC?tac_view=3&ti=1&pt=1` both: 200, move-notice present, 0 law markers).

It now redirects to **`https://texas-sos.appianportalsgov.com/rules-and-meetings?interface=LANDING_PAGE`**.

**This is checklist C1 (a source verdict is perishable) demonstrated on a source we had already surveyed and cleared for permission.** Our earlier research recorded `texreg.sos.state.tx.us` with a full robots analysis; that host no longer serves the TAC at all. It is also another instance of **B1** — HTTP 200 that is not the content you asked for.

### The new host is an Appian low-code portal
- Landing page is a JS SPA: `window.APPIAN = { loggingUri: ..., dynamicDomain: "https://texas-sos.appianportalsgov-dynamic.com", ... }`
- **No robots.txt** (404) — so no robots-based restriction, but also no stated policy
- No data endpoint found: `/rules-and-meetings/api` 404, `/rules-and-meetings/metrics` 404
- `?interface=SEARCH_TEXAS_REGISTER` returns 200 but is the same SPA shell
- No alternate official TAC host: `sos.state.tx.us/tac/` and `sos.texas.gov/tac/` both只 link to help pages

**Assessment:** Appian portals drive their UI through authenticated, session-bound POST calls against a dynamic domain. This is not a bot challenge to be respected-and-avoided, nor a robots restriction — it is an application that requires rendering. Options, in order of preference:
1. **Ask the Texas Secretary of State** for a bulk TAC extract or a documented API. The TAC is public law the state publishes; this is a reasonable request and the cleanest outcome.
2. **Headless rendering of the Appian portal.** Legitimate in principle (no challenge is being defeated, no identity misrepresented) but fragile, expensive, and needs its own permission read once the portal states one.
3. Accept a TAC gap and label Texas regulations as not covered.

**Do not** rebuild against `texreg.sos.state.tx.us`. It is gone.

## 🔴 Texas executive orders — no non-JS route found

`gov.texas.gov/organization/orders` returns 200 (100 KB) but is JS-rendered; `GA-NN` numbers and document links exist only after script execution.

Exhausted without success:
- `wp-json`, `wp-json/wp/v2/pages`, `wp-json/wp/v2/posts` → **404** (not WordPress REST, or disabled)
- `sitemap.xml` → **404**
- `/uploads/files/press/` → **403**
- News categories: `executive-order`, `executive-orders`, `order` → 200 but **0 posts, 0 GA- references**. Only `/news/category/proclamation` has content (8 posts) and those are **disaster proclamations, not executive orders**.

**Assessment:** the EO index needs the SPA's backing endpoint captured from browser network traffic — a 15-minute task with devtools open, which cannot be done from this environment. Numbering (`GA-NN` sequential per governor) and the completeness method are already known and recorded in `eo-ag-specs.md`; only the artifact URL is missing.

## Permission status unchanged
Both hosts are permitted for a truthfully-identified agent — `texasattorneygeneral.gov` and `gov.texas.gov` carry permissive `User-agent: *` groups (see `CORRECTION-texas-permitted.md`). **Neither is blocked by policy. Both are blocked by application architecture.** That distinction matters: no permission request is needed for EOs, only an endpoint.

## Handover
- **TX EOs:** needs one browser-devtools session. Everything else is ready.
- **TX TAC:** needs a decision — request bulk access from the SOS, or accept the gap. Recommend the request; it is the only route that yields an authoritative, maintainable corpus.
