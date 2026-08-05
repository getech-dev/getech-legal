# Consolidated source matrix — CA, TX, FL, IL, PA

**Research date:** 2026-08-05
**Researcher:** Claude (branch `claude/state-source-research-fl-il-pa`)
**States:** California, Texas, Florida, Illinois, Pennsylvania. **Washington and New York are excluded by instruction** (Codex's lane) and appear nowhere in this document.

This file is **additive**. It does not modify [docs/us-state-authority-source-matrix.md](../../us-state-authority-source-matrix.md), which remains the nationwide discovery matrix of record.

---

## ⚠️ SCOPE REVISION — 2026-08-05

The project owner narrowed scope after this research was completed. **Case law is served by CourtListener** and is no longer part of state ingestion.

| | Categories |
|---|---|
| **IN SCOPE (6)** | `constitution` · `statute` · `session-law` · `regulation` · `register` · `court-rule` |
| **OUT OF SCOPE (3)** | `case-law` · `attorney-general-opinion` · `executive-order` |

`session-law` and `register` are retained deliberately: statute versioning depends on session laws, and regulation effective-dating depends on the register. They are load-bearing for the two categories actually requested, not separate ambitions.

Out-of-scope rows remain in the master matrix below, marked, because the permission findings cost nothing to keep and would otherwise have to be re-derived. **They must not be ingested.** No artifact was ever downloaded for any category, so there is nothing stored to remove.

### Revised in-scope tallies — these are authoritative

| State | cleared | candidate | withheld | In-scope verdict |
|---|---|---|---|---|
| California | 4 | 1 | 1 | **PARTIAL** |
| Texas | 2 | 4 | 0 | **PARTIAL** |
| Florida | 2 | 3 | 1 | **PARTIAL** |
| Illinois | 1 | 5 | 0 | **PARTIAL** |
| Pennsylvania | 0 | 4 | 2 | **PARTIAL** |
| **Total (30)** | **9** | **17** | **4** | **0 of 5 ready** |

**The narrowed scope does not make any state ready.** It removes 15 category-investigations from the denominator, but every state still has at least one unresolved in-scope category. California comes closest — 4 of 6 cleared, blocked only by the vendor-locked CCR and unsourced bound session laws.

**Which in-scope categories are cleared:**

- **CA (4):** constitution, statutes, register, court rules
- **TX (2):** session laws, register
- **FL (2):** session laws, administrative code
- **IL (1):** court rules
- **PA (0):** none

**In-scope blockers that remain:** CA regulations (vendor), FL court rules (prohibited), PA regulations + register (prohibited), plus 17 candidate rows — of which roughly 14 exist solely because hosts refused this environment.

**Revised best first source for Illinois:** court rules (`illinoiscourts.gov/rules-law/supreme-court-rules`). The previous nomination was appellate opinions, now out of scope.

---

## How this relates to the existing matrix

The nationwide matrix states that administrative-code authentication, registers and historical holdings *"require a second-pass artifact-level inventory before an adapter is enabled."* **This document is that second pass, for five states.** The nationwide matrix answers *who publishes it*; this answers *can we retrieve it, how do we know we got all of it, and are we allowed*.

## Vocabulary crosswalk — read before using any status below

Three vocabularies are in play. The one that matters operationally is the **database CHECK constraint**, because it is what actually gates ingestion.

| My research status | `authority_sources.automation_status` (006) | Nationwide matrix term | Meaning |
|---|---|---|---|
| CLEARED | `cleared` | CLEARED | Terms + robots + rate + attribution recorded, retrieval defensible |
| NEEDS-CONFIRMATION | `candidate` | CANDIDATE / WITHHOLD | Not yet clearable — evidence missing or unreachable |
| WITHHOLD | `withheld` | WITHHOLD / VENDOR | Publisher prohibits, or routes through a commercial platform |
| *(n/a)* | `disabled` | — | Operational off-switch, not a research verdict |

> ⚠️ **Deliberate downgrade.** The nationwide matrix reserves `CLEARED` for sources with *"recorded terms, robots result, attribution, rate limits, **and publisher/API confirmation**."* Almost none of my CLEARED calls have **publisher confirmation** — I read robots and terms, I did not obtain a human yes. Under that stricter bar my `cleared` rows are really *"cleared on everything except publisher confirmation."*
>
> **Do not load these as `cleared` into `authority_sources` without deciding whether publisher confirmation is required first.** If it is, every row below becomes `candidate` except where a publisher has affirmatively directed automated use — which, across all five states, is **exactly one source**: the Texas Legislative Council FTP site.

`corpus_type` values below use the nine slugs from Codex's in-flight migration `007_expand_authority_corpus_types.sql`.

---

## Master matrix

Legend — **C** = `cleared`, **Cd** = `candidate`, **W** = `withheld`.

| State | corpus_type | Publisher | Official entry point | Status | Basis |
|---|---|---|---|---|---|
| CA | constitution | Legislative Counsel | `downloads.leginfo.legislature.ca.gov` | **C** | No robots (404); public domain per Gov. Code 10248 |
| CA | statute | Legislative Counsel | `pubinfo_2025.zip` | **C** | Same bundle; `CODES_TBL`/`LAW_SECTION_TBL` confirmed in README |
| CA | session-law | Legislative Counsel | `pubinfo_<yyyy>.zip` (chaptered bills) | **Cd** | Bound *Statutes of California* pagination unsourced |
| CA | regulation | Office of Administrative Law | `govt.westlaw.com/calregs` | **W** | **Vendor (Barclays/Thomson-Reuters); robots.txt itself 403s behind Cloudflare** |
| CA | register | Office of Administrative Law | `oal.ca.gov/california_regulatory_notice_online/` | **C** | robots allows; weekly Friday; 2018–2026 |
| CA | court-rule | Judicial Council | `courts.ca.gov/cms/rules/index/...` | **C** | robots permits `/cms/rules/`; search paths disallowed |
| CA | executive-order | Office of the Governor | `gov.ca.gov/category/executive-orders/` | **Cd** | Current admin OK; historical archive unverified (State Library 403) |
| CA | attorney-general-opinion | CA DOJ | `oag.ca.gov/opinions` | **Cd** | **Host refused TCP/443 on every attempt; nothing recorded** |
| CA | case-law | Judicial Council / LexisNexis | `courts.ca.gov/opinions/...` | **Cd** | 120-day rolling window only; full corpus is vendor-published |
| TX | constitution | Texas Legislative Council | `statutes.capitol.texas.gov` | **Cd** | Downloads exist but artifact URL hidden behind SPA |
| TX | statute | Texas Legislative Council | `statutes.capitol.texas.gov` | **Cd** | Same; legacy `/Docs/` path is a 200-returning decoy |
| TX | session-law | Texas Legislative Council | `ftp://ftp.legis.state.tx.us/bills/<session>/` | **C** ⭐ | **Publisher explicitly directs data services to FTP** |
| TX | regulation | Secretary of State | `sos.texas.gov/tac/` | **Cd** | State-published, no vendor; robots blocks every named bot, no wildcard |
| TX | register | Secretary of State | `sos.state.tx.us/texreg/` | **C** | robots empty; weekly; archived to 2000-01-28 |
| TX | court-rule | OCA / Supreme Court | `txcourts.gov` | **Cd** | **WAF block to curl and real browser alike** |
| TX | executive-order | Office of the Governor | `gov.texas.gov` | **Cd** | Host unreachable (code 000) |
| TX | attorney-general-opinion | OAG Texas | `texasattorneygeneral.gov` | **Cd** | robots permits wildcard; **ClaudeBot named and barred**; content unfetched |
| TX | case-law | OCA | `txcourts.gov` | **Cd** | Same WAF block |
| FL | constitution | Florida Legislature | `leg.state.fl.us/Statutes/` | **Cd** | Host refused TCP/443 both paths |
| FL | statute | Florida Legislature | `leg.state.fl.us/Statutes/` | **Cd** | Same |
| FL | session-law | Dept of State, Library-Archives | `laws.flrules.org/<year>/<chapter>` | **C** ⭐ | robots `Crawl-delay: 10`; dense chapter sequence; PDFs; 1822– |
| FL | regulation | Dept of State | `flrules.org/gateway/Browse.asp` | **C** | robots excludes only individual notices |
| FL | register | Dept of State | `flrules.org/Faw/FAWDocuments/...` | **Cd** | Archive index returns **HTTP 500**; no completeness method |
| FL | court-rule | Florida Courts | `flcourts.gov` | **W** | **`User-agent: * / Disallow: /` + 14-bot allowlist** |
| FL | executive-order | Executive Office of the Governor | `flgov.com` | **C** | Content-Signal `use=reference` yes, **`ai-train=no`** |
| FL | attorney-general-opinion | OAG Florida | `myfloridalegal.com/ag-opinions` | **C** | robots clean; `AGO YYYY-NN` dense; 2018–2026 observed |
| FL | case-law | Florida Courts | `supremecourt.flcourts.gov` | **W** | Same blanket prohibition |
| IL | constitution | General Assembly | `ilga.gov` | **Cd** | Host refused TCP/443 both paths |
| IL | statute | General Assembly | `ilga.gov/legislation/ilcs/` | **Cd** | Same |
| IL | session-law | General Assembly | `ilga.gov` | **Cd** | Same |
| IL | regulation | JCAR | `ilga.gov/commission/jcar/admincode/` | **Cd** | Same |
| IL | register | Secretary of State | `ilsos.gov` | **Cd** | WAF Access Denied, ref `#18.45f3d317...` |
| IL | court-rule | Supreme Court of Illinois | `illinoiscourts.gov/rules-law/supreme-court-rules` | **C** | robots `Allow: /`, only framework dirs excluded |
| IL | executive-order | Office of the Governor | `illinois.gov/government/executive-orders.html` | **C** | robots `Allow: /`; `YYYY-NN`; 2002– |
| IL | attorney-general-opinion | OAG Illinois | `illinoisattorneygeneral.gov` | **Cd** | No robots.txt exists; content unfetched |
| IL | case-law | Illinois Courts | `illinoiscourts.gov/top-level-opinions/` | **C** ⭐ | robots `Allow: /`; **anticipated-opinions list = completeness oracle** |
| PA | constitution | General Assembly / LRB | `palegis.us` | **Cd** | Host refused TCP/443 both paths |
| PA | statute | General Assembly / LRB | `palegis.us/statutes` | **Cd** | Same |
| PA | session-law | Legislative Reference Bureau | `palrb.us` | **Cd** | Host refused TCP/443 |
| PA | regulation | Legislative Reference Bureau | `pacodeandbulletin.gov/Display/pacode` | **W** | **`User-agent: * / Disallow: /`; blocks HeadlessChrome, node-spider** |
| PA | register | Legislative Reference Bureau | `pacodeandbulletin.gov/Display/pabull` | **W** | Same file, same prohibition |
| PA | court-rule | AOPC | `pacourts.us` | **Cd** | WAF Access Denied, ref `#18.b6c01302...` |
| PA | executive-order | Office of Administration | `oa.pa.gov` | **Cd** | Redirects to generic search; index not located |
| PA | attorney-general-opinion | OAG Pennsylvania | `attorneygeneral.gov` | **Cd** | Redirected to `/blocked/`, HTTP 403 |
| PA | case-law | AOPC | `pacourts.us` | **Cd** | Same WAF block |

⭐ = recommended first ingestion source for that state.

---

## Tallies

| State | cleared | candidate | withheld | Verdict |
|---|---|---|---|---|
| California | 4 | 4 | 1 | **PARTIAL** |
| Texas | 2 | 7 | 0 | **PARTIAL** |
| Florida | 4 | 3 | 2 | **PARTIAL** |
| Illinois | 3 | 6 | 0 | **PARTIAL** |
| Pennsylvania | 0 | 7 | 2 | **PARTIAL** |
| **Total** | **13** | **27** | **5** | **0 of 5 ready** |

**No state is READY-FOR-IMPLEMENTATION.** Every one has at least three unresolved categories.

---

## Cross-cutting findings

**1. Five withheld categories, two distinct causes.** Vendor capture (CA regulations → Westlaw) versus outright publisher prohibition (FL courts, PA code + bulletin). These need different remedies: the first is a licensing conversation, the second a permission request. Do not conflate them.

**2. HTTP 200 does not mean you got the document.** Texas serves a byte-identical Angular shell — with a valid `ETag` and `Last-Modified` — for `/Docs/PE/htm/PE.1.htm`, `/Docs/CN/htm/CN.1.htm` and the fabricated `/Docs/ZZ/htm/ZZ.999.htm`. **Every adapter needs a content assertion**, not just a status check. This is the highest-value engineering finding in the study.

**3. Only one publisher has affirmatively directed automated use.** The Texas Legislative Council tells legislative data services to use FTP instead of crawling the web site. Everywhere else, "permitted" means "not prohibited" — a weaker claim that the nationwide matrix's `CLEARED` bar correctly refuses to accept.

**4. `ai-train=no` appears twice** — `flgov.com` and `lrl.texas.gov`, both via Content-Signals, both stating that accessing the site constitutes agreement. **[I]** If any retrieved corpus might ever train or fine-tune a model, this must be a per-artifact stored flag, not a policy note in a doc.

**5. Named-bot blocking is now widespread.** `ClaudeBot` is explicitly `Disallow: /` on `texasattorneygeneral.gov`, `flgov.com` and `lrl.texas.gov`. The ingestion agent must send an honest, project-specific User-Agent with a contact URL — never impersonate an allow-listed agent.

**6. Nine hosts blocked this environment.** `oag.ca.gov`, `txcourts.gov`, `gov.texas.gov`, `lrl.texas.gov`, `leg.state.fl.us`, `ilga.gov`, `ilsos.gov`, `palegis.us`, `palrb.us`, `pacourts.us`, `attorneygeneral.gov`. Two returned identically-formatted WAF denials, suggesting a shared vendor blocking one address range. **[I]** Most are probably reachable from an ordinary network — but that is untested, and 20 of the 27 `candidate` rows above exist for this reason alone.
