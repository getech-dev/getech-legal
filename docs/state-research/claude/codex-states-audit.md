# Source audit — AZ, DE, NC, OH, VA, WI (states with ingesters but no source research)

**Research date:** 2026-08-05
**Researcher:** Claude
**Scope:** the agreed six in-scope categories — constitution · statutes · session laws · regulations · register · court rules.
**Status:** **PARTIAL PASS.** Four hosts were unreachable from this environment. What follows is what I verified, plus two systemic defects that apply to *all* states including Washington and New York.

Evidence tags **[S]** sourced / **[T]** tested by me / **[I]** inferred.

---

## 🔴 Finding 1 — every ingester declares its own permission status

All **16** ingestion scripts write `automation_status='cleared'` directly into `authority_sources`, and most do it twice (insert + `on conflict do update`). Verbatim from `scripts/ingest-arizona-statutes.mjs:14` **[T]**:

```sql
insert into authority_sources(...) values($1,'us-az','statute',...,'cleared',...)
on conflict(id) do update set automation_status='cleared', last_reviewed_at=current_date, ...
```

Scripts confirmed doing this **[T]**: `arizona-statutes`, `delaware-authority`, `new-york-statutes`, `north-carolina-statutes`, `ohio-code`, `virginia-regulations`, `virginia-statutes`, `wisconsin-statutes`, `authority-document`, `authority-manifest`, and all six Washington ingesters.

**Why this matters.** `automation_status` is supposed to record whether automated retrieval is *permitted*. Right now it records that an ingester ran. The code that fetches the data is the same code that certifies it was allowed to. Nothing external — no robots check, no terms review, no publisher confirmation — ever gates that value.

Note also `last_reviewed_at=current_date` **[T]**: every run stamps a fresh review date for a review that never happened. A source untouched by human eyes for a year will always look reviewed today.

**[I]** This is the exact circularity the nationwide matrix's `CLEARED` definition was written to prevent — it reserves that status for sources with *"recorded terms, robots result, attribution, rate limits, and publisher/API confirmation."* The database currently satisfies none of those conditions for any state.

**Recommendation.** Ingesters should insert `automation_status='candidate'` and never upgrade it. Promotion to `cleared` should require a separate, reviewed path — a migration, a config file under version control, or a human-run script. Also stop having ingesters write `last_reviewed_at`.

---

## 🔴 Finding 2 — Arizona is being crawled ~360× faster than the publisher asks

`www.azleg.gov/robots.txt` wildcard group, verbatim **[T]**:

```
User-agent: *
Crawl-delay: 120
Disallow: /FormatDocument.asp
Disallow: /FormatForPrint.asp
Disallow: /ExecutiveNominationsByNominee.asp
Disallow: /DocumentsForBill.asp
Disallow: /aspWebCalendar/
Disallow: /xml/
Disallow: /aspnet_client/
Disallow: /search/oop/qfullhit.asp
Disallow: /search/
Disallow: /Wordpress/
Disallow: /azlegwp/
sitemap: http://www.azleg.gov/robotsitemap.xml
```

**`Crawl-delay: 120` — one request per two minutes.** Arizona also gives `archive.org_bot` its own group with the same 120-second delay, so this is a deliberate, considered number, not a copy-paste default.

What `scripts/ingest-arizona-statutes.mjs` actually does **[T]**:
- `mapLimit(urls, 3, ...)` at line 20 — **concurrency 3**
- The only `setTimeout` in the file is a *failure* backoff inside `get()` (`1000*(i+1)`, retry only). **There is no inter-request delay on the success path.**
- It asserts `unique.length >= 45` titles, then fetches every section HTML page under each title

**[I]** Three concurrent requests with no delay against a published 120-second crawl-delay is roughly **360× the requested rate**. For a full ARS backfill that is thousands of requests. This is the profile that earns an IP block, and Arizona has stated its expectation in the one place designed for it.

**Good news:** `/arsDetail` and `/ars/` are **not** in the disallow list **[T]** — the *paths* are permitted. Only the rate is wrong. This is a fix, not a withdrawal.

**Recommendation.** Honour `Crawl-delay: 120`: concurrency 1, ≥120 s between requests. A full backfill then takes days, so run it as a resumable job — the script already checkpoints via `authority_crawl_runs.checkpoint` **[T]**, so the machinery exists.

---

## Finding 3 — no ingester has inter-request pacing

| Script | Pacing on success path | Concurrency |
|---|---|---|
| `ingest-arizona-statutes.mjs` | none (retry backoff only) | 3 |
| `ingest-delaware-authority.mjs` | none | n/a |
| `ingest-ohio-code.mjs` | none | n/a |
| `ingest-wisconsin-statutes.mjs` | none | n/a |
| `ingest-north-carolina-statutes.mjs` | none | n/a |
| `ingest-virginia-statutes.mjs` | none | n/a |

**[T]** Arizona is the only state where I confirmed a published crawl-delay is being breached, because it is the only one of the six whose robots.txt I could retrieve. **[I]** The absence of any pacing primitive across the board means that if any other publisher declares a crawl-delay, it will be breached by default rather than by decision.

---

## Finding 4 — Delaware: Codex picked the right host, and the wrong one is a trap

Delaware runs two regulation hosts. Tested 2026-08-05, MD5 of response bodies **[T]**:

| URL | MD5 | Verdict |
|---|---|---|
| `archive.regulations.delaware.gov/AdminCode/` | `cbd92d05daca14df33e33bf72880c40a` | real content |
| `archive.regulations.delaware.gov/AdminCode/ZZ999-nonexistent/` | `00cb2989768a40bf89c6735d1cc92b69` | **different** — distinguishes fake paths ✅ |
| `regulations.delaware.gov/AdminCode/` | `4bc566bd71718b6eca3c2a1bc9a00b2b` | Angular SPA shell |
| `regulations.delaware.gov/ZZ-fake-path/` | `4bc566bd71718b6eca3c2a1bc9a00b2b` | **identical to the above** ❌ |

**`regulations.delaware.gov` is a Texas-style trap** — same shell for any path, including fabricated ones. `archive.regulations.delaware.gov` behaves correctly.

`ingest-delaware-authority.mjs:8,20` uses the **archive** host and constrains its crawl to `hostname === "archive.regulations.delaware.gov"` and `pathname.startsWith("/AdminCode/title")` **[T]**. It carries a content assertion, as does `ingest-ohio-code.mjs` **[T]** — the only two of the six that do.

> **CORRECTION (2026-08-05, from the ingestion session, verified against the live DB).** My earlier conclusion here — "use the archive host, it's the correct choice" — was **wrong and would have caused data loss.** Two errors:
> 1. **The shell trap is PATH-specific, not host-level.** Only the Angular HTML routes (`/register/*`, `/AdminCode/*`) return the identical ~65,540-byte shell. The **API on the same `regulations.delaware.gov` host is genuine**: `/api/register/monthlyRegister` and `/api/register/{path}/{pdfFileId}` serve real per-artifact PDFs (%PDF verified, byte counts vary, R2/Postgres parity clean). I tested the HTML routes, saw a shell, and over-generalized to "whole host bad" without testing the API.
> 2. **The archive host is STALE — it stops at June 2025** (336 issue PDFs). Following my advice would have silently dropped the 14 most recent register issues (Jul 2025–Aug 2026), and the archive-only count still clears a naive ≥300 completeness gate, so the loss would not have surfaced.
>
> **Correct rule:** on SPA-fronted sites, derive inventory from the **publisher's own API index**, not from a static archive tree; treat *identical Content-Length across unrelated paths* as the shell tell; and verify each download endpoint returns the expected type (Delaware's `/preview` returns a PNG page image, not the PDF). The ingestion session ingested **350 register issues** from the API host with clean parity (549,607,782 bytes).

**Recommendation.** Document the trap so nobody "modernises" the ingester onto the newer-looking host. Add content assertions to AZ, WI and NC, which have none.

---

## Per-state source status

| State | Host | robots result | Verdict |
|---|---|---|---|
| **Arizona** | `www.azleg.gov` | Real robots.txt. `Crawl-delay: 120`; target paths permitted | **candidate** — paths OK, **rate violated** |
| **Arizona** (register/admin code) | `apps.azsos.gov` | **Cloudflare bot challenge** ("Just a moment…") | **candidate** — automated access challenged |
| **Delaware** | `delcode.delaware.gov` | HTTP 404 — no robots.txt, no restriction | **candidate** |
| **Delaware** | `regulations.delaware.gov` **API** (`/api/register/*`) | no robots.txt | **ingested & parity-clean** — genuine current source; the Angular HTML routes are a shell, the API is not; archive host is stale (stops Jun 2025) |
| **Delaware** | `courts.delaware.gov` | `User-agent: *` disallowing specific opinion download IDs only | **candidate** — those IDs must be excluded |
| **North Carolina** | `library.ncleg.gov`, `www.ncleg.gov`, `www.ncoah.com` | **all HTTP 403** | **unresolved** — unreachable here |
| **Ohio** | `codes.ohio.gov`, `registerofohio.state.oh.us` | no response (code 000) | **unresolved** |
| **Virginia** | `law.lis.virginia.gov` | 301 → 404. No robots.txt exists | **candidate**. Note it exposes an **API** at `/api` (used by `ingest-virginia-regulations.mjs`) — terms unreviewed |
| **Virginia** | `register.dls.virginia.gov` | no response (code 000) | **unresolved** |
| **Wisconsin** | `docs.legis.wisconsin.gov` | no response (code 000) | **unresolved** |
| **Wisconsin** | `www.wicourts.gov` | HTML returned, no robots.txt | **candidate** |

**Not one of these six states is `cleared` on the evidence available.** All are `candidate` or unresolved — yet the database currently records every one of them as `cleared`, per Finding 1.

---

## What I could not reach

`codes.ohio.gov`, `registerofohio.state.oh.us`, `register.dls.virginia.gov`, `docs.legis.wisconsin.gov` (no response); `library.ncleg.gov`, `www.ncleg.gov`, `www.ncoah.com` (HTTP 403). Same environment-egress pattern as the first five states.

**[I]** Since the production ingesters evidently *do* reach these hosts from the VPS, the fix is to re-run this robots audit from the VPS itself. That is a small script — fetch and store `robots.txt` for every host in `authority_sources.official_url` — and it would close every gap in this table.

---

## Recommendations, ranked

1. **Stop ingesters writing `cleared`.** Change all 16 to insert `candidate`; gate promotion behind a reviewed, version-controlled path. Also stop them stamping `last_reviewed_at`. *(Affects every state including WA and NY.)*
2. **Fix Arizona's rate** to concurrency 1, ≥120 s. Checkpointing already exists, so it can run as a long resumable backfill.
3. **Add a pacing primitive** to the shared ingestion path, defaulting to any `Crawl-delay` found in the target host's robots.txt.
4. **Add content assertions** to the AZ, WI and NC ingesters — DE and OH already have them, and Delaware and Texas both prove why.
5. **Run the robots audit from the VPS** to resolve the seven unreachable hosts.
6. **Add the register for WI, DE, VA, OH** — all four have regulation text with no register, so no effective dates.

## Honest limits of this audit

I verified robots and host behaviour where reachable, and read the ingestion scripts directly. I did **not** verify what is actually stored in R2 or Postgres, did not run any ingester, and did not confirm that Arizona's crawl has in fact been run at the rate its code implies — only that the code contains no pacing. Findings 1, 3 and 4 are read from source; Finding 2 combines a retrieved robots.txt with the script's observable structure.
