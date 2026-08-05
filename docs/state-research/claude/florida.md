# Florida — State Primary Law Source Research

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
**Scope:** State-level primary law only. No ingestion performed.
**Overall status:** **PARTIAL** — 4 categories unresolved, 2 of them by explicit publisher prohibition.

Evidence tags **[S]** sourced / **[T]** tested this session / **[I]** inferred — as defined in [california.md](california.md).

---

## Headline: Florida's judiciary forbids automated access outright

`www.flcourts.gov` and `supremecourt.flcourts.gov` serve an **identical** robots.txt that opens with a blanket prohibition and then allow-lists fourteen named bots. Verbatim, retrieved 2026-08-05 **[T]**:

```
# Disallow all
User-agent: *
Disallow: /

# But allow only important bots
User-agent: Googlebot
User-agent: Bingbot
User-agent: BingPreview
User-agent: MSNBot
User-agent: Slurp
User-agent: DuckDuckBot
User-agent: Applebot
User-agent: ia_archiver
User-agent: FacebookExternalHit
User-agent: Twitterbot
User-agent: LinkedInBot
User-agent: SiteCheck-sitecrawl by Siteimprove.com
User-agent: LinkCheck by Siteimprove.com
User-agent: Siteimprove (Accessibility)

Allow: /
Disallow: /admin/
Disallow: /site_admin/
Disallow: /search
Disallow: /search/
Disallow: /content/search
Disallow: /content/advancedsearch
Disallow: /content/tipafriend
Disallow: /layout/set/print
Disallow: /rss
Disallow: /media/
Disallow: /ezinfo/
Disallow: /user/
Disallow: /test-area/
```

This is **unambiguous** — unlike Texas's `texreg` host, which merely omitted a wildcard. Florida wrote the wildcard, set it to `Disallow: /`, and then enumerated exactly who is exempt. A legal-research ingestion agent is not on that list.

**Consequence:** Florida court rules (Category 6) and Florida appellate opinions (Category 9) are **WITHHOLD**. Not "needs a closer look" — the publisher has stated the position in the one machine-readable place designed for it. The only compliant routes are (a) written permission from the Florida courts, or (b) a different official channel that does not carry this restriction. Neither was established in this pass.

---

## Category 1 & 2 — Constitution and codified statutes 🚫 unreachable

| Field | Value |
|---|---|
| Official publisher | Florida Legislature (Online Sunshine) |
| Expected landing page | `https://www.leg.state.fl.us/Statutes/` — **could not be loaded** |
| Permission status | **NEEDS-CONFIRMATION** |

**Tested [T], both egress paths, 2026-08-05:**
- `curl https://www.leg.state.fl.us/robots.txt` → code `000`
- `curl http://www.leg.state.fl.us/robots.txt` → code `000`
- `curl https://leg.state.fl.us/robots.txt` → code `000`
- `WebFetch` on the statutes index → `ECONNREFUSED 207.126.30.18:443`

DNS resolves; TCP/443 refused from both this machine and the remote fetch service. **[I]** Consistent with IP-range filtering, but that is a hypothesis.

**Nothing recorded** — no current-through date, no download formats, no chapter/title structure, no terms. Not written from memory.

Codex's existing matrix lists the same entry point for Florida statutes and rates it `WITHHOLD; candidate` — consistent with this result, reached independently.

---

## Category 3 — Session laws (Laws of Florida) ✅ the strongest Florida source

| Field | Value |
|---|---|
| Official publisher | Florida Department of State, Division of Library and Information Services **[S]** |
| Landing page | https://laws.flrules.org/ |
| Format | **PDF** **[S]** |
| Historical coverage | General and special laws **1845–1996** archived; **territorial laws 1822–1845**; current sessions live **[S]** |
| Current session | 2026 Regular Session plus Special Sessions D, E, F **[S]** |
| Numbering | Chapters *"numbered by the Secretary of State"* sequentially; 2026 shows **chapters 1–240** plus HJR 1 **[S]** |
| URL pattern | `https://laws.flrules.org/<year>/<chapter>` — e.g. `https://laws.flrules.org/2026/1` **[T]** |
| Filename convention | `Ch_2026-001.pdf`, mapped to its originating bill (e.g. `= S 302`) **[S]** |
| Official status | Presented as *"a verbatim publication"* of enacted legislation **[S]** |
| Version signals | `Content-Type: application/pdf`, `Last-Modified: Wed, 05 Aug 2026 16:42:21 GMT` **[T]** — no `ETag` observed |
| Robots.txt | Drupal-standard. `User-agent: *` with **`Crawl-delay: 10`**; only framework internals disallowed (`/includes/`, `/misc/`, `/modules/`, `/scripts/`, `/sites/`, `/themes/`, `/admin/`, `/cron.php`, `/install.php`, `/update.php`, `/xmlrpc.php`) **[T]** |
| Auth | None **[T]** |
| Permission status | **CLEARED** |

**Why this is the best Florida target [I]:** it is state-published, PDF (stable, self-contained), robots-permissive with an explicit crawl-delay the publisher chose, and — critically — **densely sequentially numbered by chapter within each year**. That last property gives a completeness check that cannot be gamed.

**Completeness method [I], non-circular:** chapters run 1..N with no gaps by construction. Retrieve `/YYYY/1` upward until two consecutive 404s; assert the retrieved set is exactly `1..max`. Independently, each chapter PDF names its originating bill — reconcile that against the legislature's passed-bills list once `leg.state.fl.us` is reachable, giving a second check sourced from a different publisher.

**Freshness deadline [I]:** chapters appear as bills are signed, clustered after session end. Poll weekly year-round; during and for 90 days after a regular session, poll daily and alert if `max(chapter)` has not advanced in 21 days.

**Rate limit [T/I]:** honour the published `Crawl-delay: 10` exactly — 1 request per 10 s, concurrency **1**. It is the publisher's own stated number; there is no argument for exceeding it.

---

## Category 4 & 5 — Administrative code and register (FAC / FAR)

| Field | Value |
|---|---|
| Official publisher | Florida Department of State, Division of Library and Information Services **[S]** |
| Landing page | https://www.flrules.org/ |
| FAC browse | `https://flrules.org/gateway/Browse.asp` (reached via 301 from `/gateway/Division.asp`) **[T]** |
| FAR current issue | `/gateway/recentIssue.asp` → **301 → a PDF**, observed resolving to `https://flrules.org/Faw/FAWDocuments/FAWVOLUMEFOLDERS2026/52151/52151doc.pdf` **[T]** |
| FAR artifact pattern | `/Faw/FAWDocuments/FAWVOLUMEFOLDERS<YYYY>/<docid>/<docid>doc.pdf` **[T]** |
| Formats | HTML (FAC browse) and **PDF** (FAR issues) **[T]** |
| Vendor involvement | **None found** — state-hosted **[S]** |
| Auth | None **[T]** |
| Permission status | **CLEARED** for FAC/FAR retrieval; see caveat |

**Robots.txt [T]:** `flrules.org/robots.txt` has `User-agent: *` followed **only by specific individual document exclusions** — e.g.
```
Disallow:/Gateway/View_notice.asp?id=14606665
Disallow:/gateway/notice_Files.asp?ID=17577969
Disallow:/Faw/FAWDocuments/FAWVOLUMEFOLDERS2007/3331/3331doc.pdf
```
No blanket rule, no path-family exclusion. **[I]** The operator is suppressing a handful of individual notices (likely withdrawn or erroneous), not restricting the corpus. Those specific URLs **must be excluded** from any crawl — that is the whole point of listing them.

**Unresolved [T]:** `/gateway/browseIssues.asp` returned **HTTP 500**, so I could not enumerate the FAR archive index or establish its coverage years. The current issue resolves fine; historical enumeration does not. Publication frequency is likewise **not recorded** — the landing page did not state it and I will not assume it.

**Open-ended series handling [I]:** FAR issues are identified by an opaque numeric document id under a per-year volume folder, **not** a dense sequence — so integer-gap detection does **not** apply here. Completeness must instead come from the archive index (currently 500) or from a date-coverage check: every publication date in the year maps to exactly one retrieved issue. **Until `browseIssues.asp` works, Florida's register has no completeness method, which is why the state cannot be marked ready.**

---

## Category 6 — Statewide court rules 🚫

**WITHHOLD.** See headline. `www.flcourts.gov` robots.txt is `User-agent: * → Disallow: /` with a fourteen-bot allowlist **[T]**. No rule text, structure, or URL patterns are recorded — retrieving them would have meant fetching pages the publisher disallows.

---

## Category 7 — Governor's executive orders

| Field | Value |
|---|---|
| Official publisher | Executive Office of the Governor of Florida |
| Landing page | https://www.flgov.com/ |
| Permission status | **CLEARED for reference use; explicit no-training restriction** |

**Robots.txt [T]** — `www.flgov.com` uses **Content Signals**, and the wildcard group is permissive:
```
User-agent: *
Content-Signal: search=yes,ai-train=no,use=reference
Allow: /
```
plus `Disallow: /` for `Amazonbot`, `Applebot-Extended`, `Bytespider`, `CCBot`, **`ClaudeBot`**, `CloudflareBrowserRenderingCrawler`, `Google-Extended`, `GPTBot`, `meta-externalagent`.

The file also states, verbatim, that these signals are binding: *"As a condition of accessing this website, you agree to abide by the following content signals"* **[T]**.

**[I]** This is the clearest permission grant of any source in this study, and also the clearest limit:
- `use=reference` — **yes**, retrieving and citing orders in legal research is exactly reference use.
- `ai-train=no` — **the retrieved corpus must never enter model training or fine-tuning.** That must be enforced as a data-handling flag on the stored artifacts, not merely a policy note.
- The agent must not identify as `ClaudeBot`; an honest project-specific User-Agent is required.

**Not recorded:** the current Governor, EO numbering format, coverage years and pagination — I read the robots file but did not fetch the orders index, so I have no sourced basis for those.

---

## Category 8 — Attorney General opinions

| Field | Value |
|---|---|
| Official publisher | Office of the Attorney General of Florida |
| Landing page | https://www.myfloridalegal.com/ag-opinions **[T]**, HTTP 200 from this machine |
| Current Attorney General | **James Uthmeier** — read from the live page 2026-08-05 **[S]** |
| Numbering | `AGO <year>-<seq>` — observed `AGO 2026-05` (2026-03-02), `AGO 2026-04` (2026-02-25), `AGO 2026-03` **[T]** |
| Coverage observed | At least 2018 through 2026 — `AGO 2018-05`, `AGO 2018-06`, `AGO 2019-01`, `AGO 2019-02`, `AGO 2019-03` all appear via paging **[T]** |
| Pagination | Query parameter `?page=N` **[T]** |
| Robots.txt | Drupal default. `User-agent: *` with framework internals only (`/core/`, `/profiles/`, `/README.txt`); **no blanket disallow, no AI-bot blocks** **[T]** |
| Auth | None |
| Permission status | **CLEARED** |

**Reachability caveat [T]:** WebFetch received **HTTP 403** while curl from this machine received **HTTP 200** on the same URL. **[I]** The site appears to filter by client or IP range. Ingestion must be validated from the actual production egress before being relied on — a green result here does not guarantee a green result from your VPS.

**Completeness method [I]:** `AGO YYYY-NN` is a dense per-year sequence. Assert `1..max` present for each year with no gaps; a missing integer is a retrieval failure to investigate, never a silent skip. Independent second check: the annual opinion index page count must equal the number of retrieved opinions for that year.

**Freshness deadline [I]:** opinions are irregular and low-volume (5 in the first two months of 2026 **[T]**). Alert on *checking*, not publishing: re-poll page 1 weekly; escalate only if no new opinion in 180 days, which would suggest a broken feed rather than a quiet AG.

---

## Category 9 — Appellate opinions 🚫

**WITHHOLD.** Same blanket robots prohibition as Category 6 **[T]**. `supremecourt.flcourts.gov` carries a byte-identical policy to `www.flcourts.gov`.

**[I]** Florida has a Supreme Court plus six District Courts of Appeal. Whether the DCAs publish on separate hosts with separate robots policies was **not investigated** — that is a real and worthwhile follow-up, because a DCA host without the blanket rule could open part of the corpus. I did not test it and will not speculate about what those hosts contain.

---

## Blockers

| # | Category | Status | Blocker |
|---|---|---|---|
| 1 | Court rules | **WITHHOLD** | Explicit `User-agent: * / Disallow: /` with named-bot allowlist **[T]**. Needs written permission from the Florida courts. |
| 2 | Appellate opinions | **WITHHOLD** | Same. DCA hosts untested. |
| 3 | Constitution + statutes | **NEEDS-CONFIRMATION** | `leg.state.fl.us` refuses TCP/443 from both egress paths **[T]**. Nothing recorded. |
| 4 | Administrative register | **NEEDS-CONFIRMATION** | Archive index `/gateway/browseIssues.asp` returns HTTP 500 **[T]**; no completeness method exists without it. Publication frequency unrecorded. |

Also open: FAC currency/update cadence; Florida EO index (robots read, content not fetched); whether AG-site IP filtering will block the production egress.

---

## Verdict

**PARTIAL.**

Florida splits cleanly into a strong half and a closed half. *Laws of Florida* is arguably the single best-shaped artifact source found across all five states — state-published PDFs, dense chapter numbering, an explicit publisher-chosen crawl-delay, and coverage claimed back to 1822. The FAC/FAR host is state-run with no vendor and a robots file that excludes only a handful of individual notices.

Against that, the judiciary is closed by an explicit, deliberate, machine-readable prohibition, and the legislature's own site will not accept connections. **Two of the nine categories are WITHHOLD on publisher instruction — that is a permission problem, not a research gap, and no amount of further browsing will change it.**

Florida is **not** READY-FOR-IMPLEMENTATION.

**Best first ingestion source:** `https://laws.flrules.org/<year>/<chapter>` at 1 request per 10 seconds, concurrency 1.

**Recommended rate limits [I]:** `laws.flrules.org` — **`Crawl-delay: 10`, publisher-stated, concurrency 1**. `flrules.org` — concurrency 1, ~1 req/s, with the individually-disallowed notice URLs hard-excluded. `www.myfloridalegal.com` — concurrency 1, ~1 req/s, honest User-Agent. `www.flgov.com` — concurrency 1, ~1 req/s, **`ai-train=no` enforced as a stored data flag**. `flcourts.gov` / `supremecourt.flcourts.gov` — **do not fetch**.
