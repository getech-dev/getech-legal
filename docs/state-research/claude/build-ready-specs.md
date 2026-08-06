# Build-ready source specs — verified document URL patterns

**Date:** 2026-08-05 · **Verified from:** VPS US egress, read-only · **For:** the state-law ingestion session.

Each pattern below was confirmed by a live fetch from the VPS: the real document returns HTTP 200 with real statutory-language markers, **and** a fabricated variant returns a *different* response (no shell trap). Patterns marked *needs-discovery* returned 200 but too thin to confirm — do not build on them yet.

Politeness standard for all: honest User-Agent with contact, concurrency ≤2 per host, honour any published `Crawl-delay`, checkpoint/conditional requests. Insert `authority_sources.automation_status = 'candidate'` — do not self-declare `cleared`.

## Tier A statutes — CONFIRMED patterns (7 states)

| State | Document URL pattern | Enumeration / completeness | Trap test |
|---|---|---|---|
| **Nevada** (NRS) | `leg.state.nv.us/NRS/NRS-<chap:3>.html` — e.g. `NRS-001.html` | Chapter list at `/NRS/`; assert every listed chapter resolves | ✅ 361 markers, fake differs |
| **Oregon** (ORS) | `oregonlegislature.gov/bills_laws/ors/ors<chap:3>.html` — e.g. `ors001.html` | ORS volume TOC enumerates chapters | ✅ 471 markers |
| **South Carolina** | `scstatehouse.gov/code/t<title:2>c<chap:3>.php` — e.g. `t01c001.php` | `code/statmast.php` lists titles→chapters | ✅ 244 markers |
| **West Virginia** | `code.wvlegislature.gov/<chap>-<art>-<sec>/` — e.g. `1-1-1/` | Chapter index enumerates article/section | ✅ 153 markers |
| **Minnesota** ⚠️ | `revisor.mn.gov/statutes/cite/<chapter>` — e.g. `cite/645` | `/statutes/` TOC. **⚠️ Revisor asserts compilation copyright — read terms first** | ✅ 14 markers |
| **Maryland** | `mgaleg.maryland.gov/mgawebsite/Laws/StatuteText?article=<abbr>&section=<n>` | Article list; section enumeration per article | ✅ fake differs |
| **Wyoming** | `wyoleg.gov/statutes/compress/title<NN>.pdf` — whole-title PDFs | Titles 1..N; retrieve until 404 | ✅ PDF, fake differs |

## Tier A statutes — NEEDS-DISCOVERY (2 states)

- **Iowa:** `legis.iowa.gov/docs/code/<n>.pdf` returned 200 but thin (2 markers) — likely wrong path; the real Iowa Code is served per-chapter/section elsewhere. Map before building.
- **Alaska:** `akleg.gov/basis/statutes.asp` uses in-page fragments (`#01.05`), not per-document URLs — the server returns the same page regardless of anchor. Alaska needs its real document/query mechanism (folio-style) discovered.

## Regs (Tier A) — landing pages confirmed reachable, document patterns still to map

All 9 Tier A regs hosts returned real law at the landing/index level in the coarse survey (Alaska AAC, Iowa admin rules, Maryland COMAR, Minnesota rules, Nevada NAC, Oregon OARD, SC coderegs, WV CSR, Wyoming rules). Document-level URL patterns not yet trap-tested — that is the next deep-pass.

## Handoff notes

- These 7 confirmed statute patterns are safe to build ingesters against now, with the politeness standard above.
- Recommended build order for the ingestion session: **Nevada, Oregon, South Carolina, West Virginia** first (highest marker counts, simplest patterns), then Maryland/Minnesota/Wyoming, then map Iowa/Alaska.
- The nationwide survey ([nationwide-survey.md](nationwide-survey.md)) has Tiers B–E for what comes after.
- Defect fixes for the existing AZ/DE/NC/OH/VA/WI ingesters were relayed to the ingestion session directly (NC unpadded chapter numbers, VA API redirect, Ohio advisory-robots owner decision, self-declared `cleared`, Arizona crawl-delay).

**No ingester built or run here. No production data written. All read-only from the VPS.**

---

## Tier A regulations — document patterns (2026-08-05, VPS)

Unlike statutes, reg URL schemes could not be guessed — most states use search interfaces or non-obvious paths. Document-level status after index-driven discovery:

| State | Reg document pattern | Status |
|---|---|---|
| **Oregon** | `secure.sos.state.or.us/oard/displayChapterRules.action?selectedChapter=<N>` | ✅ confirmed 200 |
| **Iowa** | `legis.iowa.gov/docs/iac/chapter/<agency:2>/<chap>.pdf` — e.g. `/01/11.1.pdf` | ✅ confirmed 200 (PDF) |
| **Wyoming** | `rules.wyo.gov` search interface | landing 200; doc pattern = search-driven |
| **South Carolina** | `scstatehouse.gov/coderegs/query.php?...&category=CODEOFREGS` | search-interface only, not per-chapter files |
| Nevada, Minnesota, Maryland, WV, Alaska | index reachable; document pattern needs per-state scraping | NEEDS-DISCOVERY |

**Takeaway for the ingestion session:** statute ingesters are pattern-driven (clean). Reg ingesters mostly need an index/search-scrape step first, then per-document fetch — budget more per-state work for regs than statutes.

---

## Tier B — document patterns (2026-08-05, VPS, fetch+trap-tested)

Applying the stricter bar (real document fetch + fake-path trap test, not landing signals).

### Statutes side — CONFIRMED (3)
| State | Pattern | Trap test |
|---|---|---|
| **Michigan** | `legislature.mi.gov/Laws/MCL?objectName=mcl-<chap>-<sec>` — e.g. `mcl-8-1` | ✅ 16 marks, fake differs |
| **Louisiana** | `legis.la.gov/legis/Law.aspx?d=<docid>` (docid opaque — map via TOC) | ✅ 23 marks, fake differs |
| **Rhode Island** | `webserver.rilegislature.gov/Statutes/TITLE<N>/<chap>/INDEX.HTM` → section files | ✅ fake differs |

### Statutes side — NEEDS-DISCOVERY (SPA/vendor)
- **Kansas, New Mexico, Arkansas:** JS SPAs — links not in raw HTML; need the backend/API endpoint discovered.
- **Colorado:** statutes route through Lexis (vendor) — excluded per no-vendor rule; find the official General Assembly source or record the gap.

### Regs side — ALL need index-scraping (guesses failed: Idaho 301, Kentucky 404, Utah 404, Nebraska 404, Maine 301)
Idaho (IDAPA), Kentucky (KAR), Maine, Nebraska, Utah — landing pages reachable and real (coarse survey), but document URLs must be derived from each index/search, not guessed. Same finding as Tier-A regs: **budget an index-scrape step per state for regulations.**

## Running confirmed-pattern tally (statutes)
Tier A: Nevada, Oregon, South Carolina, West Virginia, Minnesota⚠️, Maryland, Wyoming (7)
Tier B: Michigan, Louisiana, Rhode Island (3)
**= 10 statute patterns fetch+trap-verified and build-ready.** Regs remain index-scrape work across the board.

---

## ⛔ MICHIGAN RECLASSIFIED — BLOCKED (active bot-challenge), 2026-08-05

**Michigan MCL was verified build-ready earlier today and must now be treated as BLOCKED.**

`legislature.mi.gov/Laws/MCL?objectName=...` now returns a **1,021-byte CAPTCHA interstitial** — *"Validation request. User validation required to continue… Please type the text you see in the image"*, `error code : 426`, `Number of attempts left : 5`. Real and fabricated object names return **byte-identical** bodies (`md5 ebb4dee247…`), i.e. it is now a shell for every path. A 20-second pause did not clear it.

**This is an active bot-challenge, not an advisory robots file.** It remains a hard line under the standing rule — the owner's override covers advisory `Disallow:` directives on public-law sites, explicitly **not** CAPTCHAs or challenge pages. **Do not attempt to solve or bypass it.**

**Cause:** almost certainly my own verification probing tripped the host's rate/bot defence. Michigan has been removed from the monitor rotation so we stop hitting it, and it must not be ingested.

**Remediation:** leave the host alone and let any block age out. If Michigan is wanted later, pursue it through a legitimate channel (a public-records request to the Legislative Council, or their bulk/FTP offering if one exists) rather than by retrying.

**Lesson for the survey — a source verdict is perishable.** "Verified build-ready" is true as of a timestamp, not permanently. This is precisely why the hourly verification job exists: it caught the regression the same day, rather than an ingester later storing 1,021-byte CAPTCHA pages as Michigan statutes and reporting success. Note the failure signature it flagged — `trap_ok=0`, meaning real and fake became identical. That single check is what distinguishes "the site changed" from "we fetched law".
