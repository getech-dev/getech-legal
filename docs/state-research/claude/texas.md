# Texas — State Primary Law Source Research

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
**Overall status:** **PARTIAL** — 4 categories unresolved (see [Blockers](#blockers)).

Evidence tags **[S]** sourced / **[T]** tested by me this session / **[I]** inferred — as defined in [california.md](california.md).

---

## ⚠️ Read this before anything else: two Texas-specific traps

### Trap 1 — the statutes site returns HTTP 200 for URLs that do not exist

`statutes.capitol.texas.gov` was rebuilt as an Angular single-page app. The legacy per-chapter pattern `https://statutes.capitol.texas.gov/Docs/<CODE>/htm/<CODE>.<chapter>.htm` **still returns HTTP 200, with `Content-Length: 250874`, a valid `ETag: "ba81b59f21e2dc1:0"` and `Last-Modified: Tue, 12 May 2026 15:11:35 GMT`** — but the body is the SPA shell, not statute text.

Proof **[T]**, run 2026-08-05 — MD5 of the response body for four different paths:

| Path | MD5 |
|---|---|
| `/Docs/PE/htm/PE.1.htm` (Penal Code ch. 1) | `efea928e141b80aab41ab6d59381c80a` |
| `/Docs/CN/htm/CN.1.htm` (Constitution art. 1) | `efea928e141b80aab41ab6d59381c80a` |
| `/` (site root) | `efea928e141b80aab41ab6d59381c80a` |
| `/Docs/ZZ/htm/ZZ.999.htm` (**nonexistent code**) | `efea928e141b80aab41ab6d59381c80a` |

All four are byte-identical, including a fabricated code that cannot exist. By contrast `/api/codes` returns a genuine HTTP 404 of 1,245 bytes **[T]** — so the server 404s unknown paths generally but rewrites `/Docs/*` to the shell.

**Consequence:** any ingestion that reuses the old Texas URL pattern will store 250 KB of JavaScript shell as "Penal Code Chapter 1", report success, pass an HTTP-status check, pass an ETag freshness check, and pass a non-empty-body check. **A content assertion — the retrieved document must contain its own code name and chapter heading — is mandatory for Texas.** This is the single most important finding in this file.

### Trap 2 — Texas explicitly prohibits data mining of its legislative web site

Verbatim, from `ftp://ftp.legis.state.tx.us/Acceptable_Use_FTP_Public_Site.txt`, retrieved 2026-08-05 **[T]**:

> The Texas Legislative Council believes that the data provided on this FTP site will be the same as the data provided on the www.legis.state.tx.us site. Therefore, the TLC requires that legislative data services companies stop data mining the www.legis.state.tx.us site so that the public does not have to compete with these companies for access.
>
> The TLC monitors its Internet servers. If legislative data services companies persist in data mining the public Internet servers, the TLC will block connections to the servers.

**[I]** This is not boilerplate and it names our category of user directly — a legal-data service is a "legislative data services company". The policy is not a prohibition on access; it is a **routing instruction**: use the FTP site, do not crawl the web site. Any Texas ingestion must therefore prefer FTP and must not crawl `www.legis.state.tx.us` / `capitol.texas.gov` HTML. Ignoring this risks an IP block that the operator has stated in advance they will apply.

Also verbatim from the same file **[T]**:
> The information obtained from this site is not intended to replace official versions of that information and is subject to revision. The Texas Legislature presents this information without warranties, express or implied, regarding the information's accuracy, timeliness, or completeness.

---

## Category 1 — State constitution

| Field | Value |
|---|---|
| Official publisher | Texas Legislative Council (TLC) — *"The Texas Legislative Council maintains this resource as a public service"* **[S]** |
| Official landing page | https://statutes.capitol.texas.gov/ |
| Information / terms page | http://statutes.capitol.texas.gov/information/ |
| Current-through | *"The constitutional provisions found on this website are current through the amendments approved by voters in November 2025."* **[S]** |
| Formats offered | PDF, Word and HTML export; *"Full Code PDF"* (all chapters in one file) or *"individual zipped chapter files"* via a download icon in the header / viewer menu **[S]** |
| API | No public API found. `/api/codes`, `/api/statutes`, `/api/document/...` all return 404 **[T]** |
| Robots.txt | `statutes.capitol.texas.gov/robots.txt` returns the SPA shell, i.e. **no robots.txt exists** **[T]** |
| Auth | None **[T]** |
| Attribution | *"All information collected or maintained by the TLC is subject to the provisions of the Texas public information law (Chapter 552, Texas Government Code)"* **[S]** |
| Permission status | **NEEDS-CONFIRMATION** |

**Why not CLEARED:** downloads demonstrably exist **[S]**, but they are triggered from inside the Angular UI and **I did not identify the underlying artifact URL** — the legacy `/Docs/` path is a decoy (Trap 1) and no API root responded. Ingestion cannot be specified until the real endpoint is captured from browser network traffic. That is a 15-minute task with devtools open; it was not possible from this environment.

---

## Category 2 — Codified statutes (Texas Codes)

Same site, same publisher, same unresolved artifact URL.

| Field | Value |
|---|---|
| Current-through | *"The statutes available on this website are current through the 89th 2nd Called Legislative Session, 2025."* **[S]** |
| Update frequency | Following legislative sessions; no specific schedule published **[S]** |
| Codes covered | Agriculture, Alcoholic Beverage, Business & Commerce, Criminal Procedure, Education, Family, Government, Health & Safety, Insurance, Labor, Local Government, Natural Resources, Occupations, Penal, Property, Tax, Transportation, Utilities, Water and others **[S]** |
| Expected artifact count | **Do not fix a count.** Enumerate codes from the site's own code list, then chapters per code from each code's TOC **[I]** |
| Completeness check | Two non-circular checks: (1) every code in the published code list resolves to a downloaded artifact; (2) every chapter number in each code's TOC resolves to text **containing that code name and chapter heading** — the content assertion from Trap 1 **[I]** |
| Version signals | `ETag` and `Last-Modified` are served **[T]** — but see Trap 1: they are the shell's headers and are **worthless as freshness signals** on `/Docs/` paths |
| Permission status | **NEEDS-CONFIRMATION** |

---

## Category 3 — Session laws (General and Special Laws of Texas)

| Field | Value |
|---|---|
| Official publisher | Texas Legislative Council (enrolled bills); Legislative Reference Library (bound session laws) |
| Bulk channel | `ftp://ftp.legis.state.tx.us/bills/<session>/billtext/<format>/<bill type>/<grouping of 100>` **[S/T]** |
| Formats | DOC, PDF, HTML **[S]** |
| Enrolled version | Bill version code **`F` = Enrolled** — this is the session-law text **[S]** |
| Naming convention | `<chamber><type><5-digit suffix><version>`, e.g. `HB00001F` **[S]** |
| Sessions available | Directory per session, e.g. `81R` (2009), `80R` (2007), `79R` (2005) **[S]** |
| Change detection | *"A file named history.log located under the history folder identifies when individual bill files have been updated."* **[S]** — a first-class, publisher-provided change feed |
| Bill history data | XML, at `/bills/<session>/billhistory/<bill type>/<grouping of 100>` **[S]** |
| Cross-check reports | `passed.htm`, `signedbygov.htm`, `vetoedbygov.htm`, `effectiveimmed.htm`, `effective90days.htm`, `effectivesept1.htm`, `effectivejan1.htm`, `filedwogovsign.htm` per session **[S]** |
| Robots.txt | N/A — FTP protocol, governed instead by the Acceptable Use file **[T]** |
| Auth | Anonymous FTP **[S/T]** |
| Permission status | **CLEARED** — this is the channel the publisher explicitly directs data services to use |

**[T]** FTP root listing confirmed 2026-08-05: `Acceptable_Use_FTP_Public_Site.txt`, `bills`, `FTPHealthCheck.txt`, `journals`, `my_dir`, `pub`, `statutes`.

**A `statutes` directory exists at the FTP root [T]** — but listing `ftp://ftp.legis.state.tx.us/statutes/` returned **empty** on two attempts **[T]**. Either it is genuinely empty or listing is restricted. **[I]** If that directory can be populated or opened, it is very likely the correct answer to Categories 1 and 2 and would move Texas materially closer to ready. **This is the highest-value single follow-up question for Texas.**

**Completeness method [I], non-circular:** the per-session summary reports (`passed.htm`, `signedbygov.htm`, `vetoedbygov.htm`) are produced independently of the bill-text tree. Reconcile the enrolled-bill files retrieved against the union of those report lists — a bill on `passed.htm` with no `...F` artifact is a definite gap. Then apply the dense-sequence check on the five-digit bill suffix within each bill type as a second, independent pass.

**Freshness deadline [I]:** poll `history.log` per session; during a legislative session it should change on any business day with floor activity. Alert if unchanged for 7 days while the legislature is in session.

**Bound volume caveat [I]:** enrolled bill text is not the paginated *General and Special Laws of Texas*. The Legislative Reference Library is the source for bound volumes, and **I could not reach it** — `https://lrl.texas.gov/legis/sessionLaws.cfm` returned **HTTP 403** to both WebFetch and a browser-UA curl **[T]**, despite `lrl.texas.gov/robots.txt` containing `User-agent: *` / `Allow: /` **[T]**. Coverage years and URL patterns for bound session laws are therefore **not recorded** — I will not supply them from memory.

---

## Category 4 — Administrative code (Texas Administrative Code)

**This is where Texas beats California outright: the TAC is published by the state itself, with no commercial intermediary.**

| Field | Value |
|---|---|
| Official publisher | Office of the Texas Secretary of State **[S]** |
| Official landing page | https://www.sos.texas.gov/tac/index.shtml — *"Please note that the Texas Secretary of State maintains the Administrative Code"* **[S]** |
| Viewer | `https://texreg.sos.state.tx.us/public/readtac$ext.ViewTAC` (host confirmed live **[T]**; exact viewer path **not individually verified**) |
| Codification path | Rulemaking actions are *"codified into the Texas Administrative Code"* after adoption **[S]** |
| Format | HTML **[S]** |
| Vendor involvement | **None found** — state-hosted **[S]** |
| Auth | None **[T]** |
| Permission status | **NEEDS-CONFIRMATION** (robots posture — see below) |

**Robots.txt for `texreg.sos.state.tx.us`, verbatim and complete [T]:**
```
User-agent: FacebookExternalHit
Disallow: /
User-agent: bingbot
Disallow: /
User-agent: GPTBot
Disallow: /
User-agent: ChatGPT-User
Disallow: /
User-agent: OAI-SearchBot
Disallow: /
User-agent: Googlebot
Disallow: /
User-agent: AhrefsBot
Disallow: /
User-agent: meta-externalagent
Disallow: /
User-agent: DataForSeoBot
Disallow: /
```

**Reading this honestly.** There is **no `User-agent: *` rule**, so under the robots standard a generic agent is not disallowed — a purely technical reading says "permitted". But the operator has blocked *every* major search engine and *every* major AI crawler by name. **[I]** The absence of a wildcard is far more likely to be an artifact of enumerating known bots than a deliberate invitation to unlisted ones. Ingesting at scale on a "you didn't list me" theory is technically defensible and practically hostile, and it is exactly the posture that gets an IP blocked.

**Recommendation:** treat as NEEDS-CONFIRMATION. Contact the Secretary of State's Texas Register section, describe the intended use and volume, and request written confirmation. This is a low-risk ask — the TAC is public law published by the state — and a written yes converts Texas's single best regulatory source to CLEARED.

---

## Category 5 — Administrative register (Texas Register)

| Field | Value |
|---|---|
| Official publisher | Office of the Texas Secretary of State **[S]** |
| Landing page | https://www.sos.state.tx.us/texreg/index.shtml |
| Current issue (HTML) | `/texreg/sos/index.html` **[S]** |
| Current issue (PDF) | `/texreg/pdf/currview/index.shtml` **[S]** |
| Archive (HTML) | `/texreg/archive/index.shtml` **[S]** |
| Archive (PDF) | `/texreg/pdf/backview/index.shtml` **[S]** |
| Search portal | `https://texas-sos.appianportalsgov.com/rules-and-meetings?interface=SEARCH_TEXAS_REGISTER` **[S]** |
| Formats | HTML **and** PDF **[S]** |
| Update frequency | **Weekly** **[S]** |
| Current-through | Current issue **2026-07-31** **[S]** |
| Historical coverage | **January 28, 2000 to present** **[S]** |
| Robots.txt | `www.sos.state.tx.us/robots.txt` → HTTP 200, **empty body**, no restrictions **[T]** |
| Auth | None |
| Permission status | **CLEARED** (for the `www.sos.state.tx.us` host) |

**Scope note [S]** — the Texas Register carries *"proposed, adopted, withdrawn, and emergency rule actions, notices of state agency review of agency rules, governor's appointments, attorney general opinions, and miscellaneous documents."*

**[I]** That single sentence is strategically important: the Texas Register is a **secondary, robots-clear channel for AG opinions** (Category 8) and for gubernatorial action (Category 7), both of whose primary hosts are unreachable from here. Texas concentrates several categories into one weekly, archived, state-hosted publication. If only one Texas source could be ingested, this is the highest-leverage one.

**Official-status disclaimer [S]:** *"The Secretary of State is not responsible for the information or content that is contained in Texas Register notices. Nor does the SOS make any representations as to sufficiency or accuracy of the posted information."*

**Open-ended series handling.**
- **Gap detection:** the Register is weekly and issues are numbered per volume-year. Two independent checks — (1) dense issue-number sequence within each volume; (2) every publication week from 2000-01-28 to now maps to exactly one issue. Neither check reads from the other.
- **Freshness deadline:** a new issue must appear within **10 days** of the prior issue's date. Weekly cadence plus slack for holiday weeks. **[I]**

---

## Category 6 — Statewide court rules 🚫 unreachable

| Field | Value |
|---|---|
| Official publisher | Supreme Court of Texas / Texas Court of Criminal Appeals, via the Office of Court Administration **[I]** — *not verified from source* |
| Expected landing page | `https://www.txcourts.gov/rules-forms/rules-standards/` — **could not be loaded** |
| Permission status | **NEEDS-CONFIRMATION** |

**Tested [T], three independent clients, 2026-08-05:**
- `curl https://www.txcourts.gov/robots.txt` → **HTTP 403**
- `curl https://search.txcourts.gov/robots.txt` → **HTTP 403**
- In-app browser navigation to `https://www.txcourts.gov/rules-forms/rules-standards/` → redirected to a block page titled **"Service unavailable"**, body *"The request is blocked."*, reference `20260805T145037Z-155bbdbc6445gqb7hC1MADgv6c0000000m4g00000000400t`

**[I]** The reference-ID format and block wording are characteristic of an Azure Front Door / WAF rule. Because a real browser session was refused identically to curl, this is **not** a user-agent problem — the environment's egress range appears to be blocked outright.

**No Texas court-rule details are recorded** — no rule set names, no URL patterns, no formats, no currency dates — because I could not reach the source. Nothing here is written from memory.

---

## Category 7 — Governor's executive orders 🚫 unreachable

| Field | Value |
|---|---|
| Official publisher | Office of the Governor of Texas |
| Expected landing page | `https://gov.texas.gov/` — **could not be loaded** |
| Permission status | **NEEDS-CONFIRMATION** |

**Tested [T]:** `curl https://gov.texas.gov/robots.txt` → exit code `000`, no response.

**Deliberately not recorded:** the current Governor's name, executive order numbering format, coverage, and pagination. I did not verify who holds the office as of 2026-08-05 and will not assert it. (Contrast California, where I *did* confirm the sitting governor on the live site before recording it.)

**Viable secondary route [S]:** the Texas Register publishes *"governor's appointments"* and gubernatorial documents, and `www.sos.state.tx.us` is reachable and robots-clear **[T]**. **[I]** Whether the Register carries the full text of executive orders — as opposed to appointments only — is **unconfirmed** and must be checked before relying on it.

---

## Category 8 — Attorney General opinions

| Field | Value |
|---|---|
| Official publisher | Office of the Attorney General of Texas |
| Landing page | https://www.texasattorneygeneral.gov/ (host reachable **[T]**) |
| Secondary official channel | Texas Register — carries *"attorney general opinions"* **[S]** |
| Robots.txt | Reachable, 23 `User-agent` blocks **[T]** |
| Permission status | **NEEDS-CONFIRMATION** |

**Robots findings [T]:**
- A wildcard block **does** exist: `User-agent: *` with `Disallow: /*?search-header=` only, plus a second `User-agent: *` block carrying standard Drupal path exclusions (`/admin/`, `/user/login/`, `/index.php/search/`, etc.).
- **`User-agent: ClaudeBot` → `Disallow: /`** — explicitly named and fully blocked, alongside `GPTBot`, `ChatGPT-User`, `PerplexityBot`, `Bytespider`, `Amazonbot`, `Applebot`, `Bingbot`, `SemrushBot`, `AhrefsBot`, `facebookexternalhit`, `Meta External Agent`, `TikTokSpider` and others.
- `CludoBot` is allowed with `Crawl-delay: 40`.

**[I]** Under a strict robots reading, a crawler that is not one of the 20+ named agents falls under `User-agent: *` and **is permitted** to fetch opinion pages. Two hard constraints follow, and they are not optional:
1. The ingestion agent **must not** identify as `ClaudeBot` or any other named-blocked agent. It must send its own honest, project-specific User-Agent with a contact URL. Spoofing an allowed agent would be a deliberate circumvention.
2. The only crawl-delay the operator has expressed anywhere in the file is **40 seconds** (for CludoBot). **[I]** That is the site's own stated tolerance for a permitted bot; taking it as the ceiling — i.e. no faster than roughly 1 request per 40 s — is the defensible reading. Do not use a generic 1 req/s here.

**Why still NEEDS-CONFIRMATION rather than CLEARED:** I did not fetch the opinions section itself, so numbering scheme, coverage years, formats, index structure and pagination are **unrecorded**. The permission analysis above is complete; the source analysis is not.

**Cross-check opportunity [I]:** because AG opinions also appear in the Texas Register **[S]**, the Register archive gives an *independent* list of opinions to reconcile against anything retrieved from the AG site — a genuinely non-circular completeness check, and a rare luxury.

---

## Category 9 — Supreme Court and appellate opinions 🚫 unreachable

| Field | Value |
|---|---|
| Official publisher | Supreme Court of Texas, Court of Criminal Appeals, and 14 intermediate Courts of Appeals, via the Office of Court Administration **[I]** — *not verified from source* |
| Expected hosts | `www.txcourts.gov`, `search.txcourts.gov` — **both HTTP 403** **[T]** |
| Permission status | **NEEDS-CONFIRMATION** |

Same block as Category 6, same evidence. **No opinion URL patterns, formats, coverage, or retrieval methods are recorded.**

**[I]** Texas is structurally more complex than most states here: it has a **bifurcated court of last resort** — a Supreme Court for civil matters and a Court of Criminal Appeals for criminal matters — plus 14 intermediate appellate courts. Any Texas opinion ingestion must model two apex courts, not one. I flag this as a design consideration rather than a sourced fact, since I could not reach the judiciary's site to confirm the current court structure.

---

## Blockers

| # | Category | Status | Blocker |
|---|---|---|---|
| 1 | Constitution + statutes | **NEEDS-CONFIRMATION** | Downloads exist **[S]** but the artifact URL is hidden behind an Angular UI; the legacy `/Docs/` pattern is a 200-returning decoy **[T]**. Needs one browser-devtools session to capture the real endpoint. |
| 2 | Court rules | **NEEDS-CONFIRMATION** | `txcourts.gov` returns 403 / WAF block page to curl *and* a real browser from this environment **[T]**. Nothing recorded. |
| 3 | Executive orders | **NEEDS-CONFIRMATION** | `gov.texas.gov` does not respond (code 000) **[T]**. Nothing recorded, including the current officeholder. |
| 4 | Appellate opinions | **NEEDS-CONFIRMATION** | Same `txcourts.gov` block **[T]**. |

Secondary open items: the empty-but-present `ftp://ftp.legis.state.tx.us/statutes/` directory **[T]**; bound *General and Special Laws* volumes (lrl.texas.gov 403 **[T]**); whether the Texas Register carries full executive-order text; the exact TAC viewer path.

---

## Verdict

**PARTIAL.**

Texas has a genuinely excellent, publisher-sanctioned bulk channel (anonymous FTP with a `history.log` change feed and independent cross-check reports), a state-published administrative code with **no commercial intermediary** — structurally better than California — and a weekly Register archived to 2000 that doubles as a secondary channel for AG opinions and gubernatorial documents.

Against that: four of nine categories are unresolved, three of them purely because this environment cannot reach `txcourts.gov`, `gov.texas.gov` or `lrl.texas.gov`. **[I]** Those three are very likely resolvable in an afternoon from an ordinary network connection — they are environment failures, not source failures, and I have deliberately not dressed them up as either resolved or as evidence the sources are deficient.

Texas is **not** READY-FOR-IMPLEMENTATION.

**Best first ingestion source:** `ftp://ftp.legis.state.tx.us/bills/<session>/` — the only channel the publisher has affirmatively directed data services toward **[T]**, anonymous, format-diverse, with a built-in change log and independent reconciliation reports.

**Recommended rate and concurrency limits [I]:**
- `ftp.legis.state.tx.us` — concurrency **2**, modest throughput. The operator monitors servers and has stated it will block persistent heavy users **[T]**.
- `www.sos.state.tx.us` — concurrency **2**, ~1 req/s (no robots restrictions **[T]**).
- `texreg.sos.state.tx.us` — **hold** pending written confirmation; if cleared, concurrency **1**, ≤1 req/s.
- `www.texasattorneygeneral.gov` — concurrency **1**, **≤1 request per 40 s**, honest project User-Agent, never `ClaudeBot` **[T]**.
- `capitol.texas.gov` / `www.legis.state.tx.us` HTML — **do not crawl**. Explicit publisher instruction **[T]**.
