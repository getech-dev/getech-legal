# Nationwide ingest-worthiness survey — remaining 37 states + DC

**Date:** 2026-08-05
**Run from:** production VPS US egress `161.129.65.119`, read-only. No writes to R2, Postgres, Coolify, or the worker.
**Method:** for each state's official statutes host and administrative-code host, a single GET measuring: reachability code, presence of real law markers in the raw response, and active bot-challenge detection.
**Nature of this pass:** **coarse triage**, not full URL-pattern mapping. `LAW` = landing page serves real law to a normal request. `thin`/`3xx`/`4xx` = reachable but the *landing* page is a JS app or redirect, so the real document URL still needs discovery (exactly the second-pass work already done for IL/PA/WI/NC/VA). `WAF` = active challenge (hard line). `000` = unreachable even from the US VPS.

This survey answers "**is it worth building an ingester, and what stands in the way**" — it does **not** by itself make any state build-ready. Treat every row as a lead requiring the same deep pass done for the first eight.

---

## Tier A — clean both sides (statutes + regs serve real law): build-priority

| State | Statutes host | Regs host |
|---|---|---|
| Alaska | `akleg.gov/basis/statutes.asp` ✅ | `akleg.gov/basis/aac.asp` ✅ |
| Iowa | `legis.iowa.gov/law/iowaCode` ✅ | `legis.iowa.gov/law/administrativeRules` ✅ |
| Maryland | `mgaleg.maryland.gov` ✅ | `dsd.maryland.gov` (COMAR) ✅ |
| Minnesota | `revisor.mn.gov/statutes` ✅ | `revisor.mn.gov/rules` ✅ ⚠️ |
| Nevada | `leg.state.nv.us/NRS` ✅ | `leg.state.nv.us/NAC` ✅ |
| Oregon | `oregonlegislature.gov` ORS ✅ | `sos.state.or.us/oard` ✅ |
| South Carolina | `scstatehouse.gov/code` ✅ | `scstatehouse.gov/coderegs` ✅ |
| West Virginia | `code.wvlegislature.gov` ✅ | `apps.sos.wv.gov/adlaw/csr` ✅ |
| Wyoming | `wyoleg.gov/statutes` (PDF) ✅ | `rules.wyo.gov` ✅ |

**9 states** where both primary categories serve real public law to a plain request. These are the next build targets after the first eight.

⚠️ **Minnesota caveat:** the Revisor asserts *compilation copyright* on the statutes (flagged in the nationwide matrix). The individual statutes are public-domain government edicts, but MN claims rights in the compiled arrangement. Worth a terms read before ingesting — a rare case where the government-edicts doctrine meets a state copyright assertion.

## Tier B — one side clean, other needs path discovery (mostly SPA/redirect, not blocked)

| State | Statutes | Regs |
|---|---|---|
| Arkansas | path work | `sos.arkansas.gov` ✅ |
| Colorado | 301 (Lexis-routed ⚠️) | `sos.state.co.us/CCR` ✅ |
| Idaho | `legislature.idaho.gov` ✅ | 500 — path work |
| Kansas | 301 — path work | `sos.ks.gov` KAR ✅ |
| Kentucky | `legislature.ky.gov` ✅ | 302 — path work |
| Louisiana | 302 — path work | `doa.la.gov` LAC ✅ |
| Maine | `legislature.maine.gov` ✅ | 301 — path work |
| Michigan | 404 — path work | `lara.state.mi.us` ✅ |
| Nebraska | `nebraskalegislature.gov` ✅ | 404 — path work |
| New Mexico | 404 — path work | `srca.nm.gov` NMAC ✅ |
| Rhode Island | thin (SPA) | `rules.sos.ri.gov` ✅ |
| Utah | `le.utah.gov/xcode` ✅ | 404 — path work |

**12 states** one deep-pass away from build-ready on both sides.

## Tier C — both sides need path discovery (JS apps / redirects, reachable)

Indiana, Montana, New Hampshire, North Dakota, South Dakota, Tennessee.
**6 states** — reachable, but landing pages are apps; real document URLs need mapping. No blocks detected.

## Tier D — active WAF on one host (hard line on that host; find alt or accept gap)

| State | WAF host | Other side |
|---|---|---|
| Hawaii | statutes `capitol.hawaii.gov` (Cloudflare 403) | regs ✅ |
| Massachusetts | regs `mass.gov` (403) | statutes ✅ |
| Missouri | regs `sos.mo.gov` (403) | statutes ✅ |
| Oklahoma | regs `rules.ok.gov` (403) | statutes 000 |
| New Jersey | regs (WAF) | statutes 500 |
| Mississippi | statutes (WAF; Justia mirror anyway — not official) | regs ✅ |
| Connecticut | regs `eregulations.ct.gov` (403) | statutes 000 |

**7 states** with an active bot-challenge on one host. Per the owner decision, active challenges are **not** defeated. Next step: find an alternate official host (many states publish the same code on a second endpoint) or record the gap.

## Tier E — unreachable even from the US VPS (needs alternate host / retry)

Alabama statutes (`alisondb` 000), Connecticut statutes (000), New Jersey statutes (500), Oklahoma statutes (000), DC statutes (`code.dccouncil.gov` 000 — usually open, likely timeout, retry), Vermont (both 000 — likely slow host, retry).

**These are not confirmed dead** — several are known-good sites that timed out or use a different current host than the nationwide matrix lists. Re-probe with alternate hosts and longer timeouts before concluding anything.

---

## Tally

| Tier | Count | Meaning |
|---|---|---|
| A — clean both sides | 9 | next build targets |
| B — one side clean | 12 | one deep-pass from ready |
| C — path discovery both | 6 | reachable, needs mapping |
| D — active WAF one host | 7 | hard line; find alt host |
| E — unreachable/retry | ~6 | re-probe alt hosts |

Plus the **8 already deep-mapped** (CA, TX, FL, IL, PA, + AZ/DE/NC/OH/VA/WI/WI verified) → **~48 of 51 jurisdictions now have at least a reachability+permission verdict.**

## What this changes

- The US VPS egress makes **the large majority of states reachable** — the home-IP wall was the main obstacle, exactly as the owner predicted.
- Roughly **21 states (Tiers A+B)** are one modest step from build-ready.
- The genuine obstacles are now narrow and specific: ~7 active WAFs, a handful of vendor-routed statutes (GA, MS, CO via Lexis — excluded per the no-vendor rule, need official alt), Minnesota's compilation-copyright claim, and ~6 hosts to re-probe.

## Next actions (not yet done)

1. **Deep-pass Tier A (9 states):** map exact document URL patterns + content assertions + completeness method, as done for the first eight. These become build-ready.
2. **Deep-pass Tier B statutes/regs gaps (12 states):** find the real document URL behind each SPA/redirect.
3. **Tier D:** locate alternate official hosts that aren't behind the WAF.
4. **Tier E:** re-probe with corrected hosts and longer timeouts.
5. Fold all verdicts into per-state manifests using the `authority_sources` schema.

**No ingester was built or run for any state in this survey. No production data was written.**

---

## Cross-session corrections (2026-08-05, from the ingestion session, DB-verified)

- **Washington statutes ARE ingested** (re-corrected — my prior "not complete" note was wrong). `us-wa-rcw-archive` is not a historical back-catalogue: it is the **certified 2026 complete-title snapshot** — 100 complete-title PDFs + Dispositions + Index (397,875,493 bytes), structurally identical to `us-wa-wac-current` and Delaware's `us-de-code`. The word "archive" in the source id denotes the Code Reviser's certified annual snapshot, not old editions. The lone `us-wa-rcw` fixture (`rcw/1.08.080`) is **redundant clutter, not a coverage gap** — do not queue a WA current-RCW crawl. All four owner scope categories are present for WA (constitution/statutes, regulations, court rules, session laws/registers), parity clean on 10 sources. What genuinely remains open is a **count-derivation check** (do 1,137 register issues + 197 session-law volumes equal the complete official inventory?) — a check against the publisher's index, not a crawl. `us-wa-ag-opinions` (821) and `us-wa-executive-orders` (539) are **scope-extra** (outside the owner's four categories) — don't count them toward completeness.
- **New York statutes ARE complete** — `us-ny-openleg-laws` = 137/137 objects, 144 MB, crawl run `completed`. My earlier "69/137 paused" was a stale figure; disregard it.
- **Delaware:** the register shell-trap is path-specific (Angular HTML routes only); the **API on `regulations.delaware.gov` is genuine and current** and is the correct source — the archive host is stale (June 2025). See the correction in [codex-states-audit.md](codex-states-audit.md). Delaware done on the ingestion side: code 32/32, court-rules 119/119, admin-code 1,161/1,161, register 350/350, all parity-clean; session laws in progress.
- **Delaware discovery/fetch split:** `legis.delaware.gov` 403s the worker on the `/SessionLaws` index but serves chapter pages + `GetPdfDocument` PDFs fine — so *discovery* runs VPS-side (curl_cffi) while *artifact fetch* runs in the worker. Useful pattern for other 403-on-index states.
- **Owner-decision hygiene:** my "advisory robots → crawl" note records what the owner told **this** session directly. The ingestion session correctly declined to act on it second-hand — authorization to crawl `Disallow:/` sites must come to that session from the owner directly, not relayed through me. My recorded decision governs only my own read-only probing.
- **Ingestion session scope:** currently Delaware then Texas only, by owner instruction. My defect reports for NC (unpadded `Chapter_<N>.pdf`), VA (API 301), and Arizona (Crawl-delay 120 vs concurrency 3) are **open items for the owner** — that session is not fixing them.

---

## SCOPE EXPANDED to six categories (owner, 2026-08-05, via ingestion session)

Every state now needs SIX categories, not four: **1** constitution/statutes · **2** regulations · **3** court rules · **4** session laws + registers · **5** executive orders (NEW) · **6** AG opinions (NEW). Still excluded: judicial case law (CourtListener), municipal ordinances, agency guidance, secondary sources. EO/AG specs → [eo-ag-specs.md](eo-ag-specs.md).

### The hallucination-by-omission hazard — coverage must be EXPLICIT
The real risk is **inconsistency, not inclusion.** WA has 821 AG opinions + 539 EOs ingested; DE currently has zero of either. A user asking "any Delaware AG opinions on X?" gets an empty result and concludes **none exist** — an omission that reads as an answer. So per-category coverage must be recorded so **"not ingested" is distinguishable from "does not exist."**

**Coverage-state vocabulary** (to attach per state × per category):
- `INGESTED` — in the corpus, parity-verified
- `SOURCE-VERIFIED` — document pattern + trap test confirmed, not yet ingested
- `SOURCE-CANDIDATE` — reachable, pattern not yet confirmed
- `BLOCKED` — active WAF / vendor-only (record the reason)
- `NONE-EXIST` — the state genuinely does not produce this category (must be asserted from a source, never inferred from an empty crawl)

The distinction between `SOURCE-CANDIDATE`/`BLOCKED` and `NONE-EXIST` is the whole point: only `NONE-EXIST`, sourced, may surface to a user as "there are none."

### EO/AG coverage known so far
| State | Executive orders | AG opinions |
|---|---|---|
| Washington | INGESTED (539) | INGESTED (821) |
| Texas | SOURCE-VERIFIED (index; GA-NN) | **SOURCE-VERIFIED** (kp-NNNN.pdf, trap-confirmed) |
| Delaware | SOURCE-VERIFIED (index; seq int) | SOURCE-VERIFIED (YY-IBNN date-slug) |
| All other 48 | SOURCE-CANDIDATE (to survey) | SOURCE-CANDIDATE (to survey) |

Filling this matrix for all 51 × 6 is the expanded research target. Every future deep-pass carries EO + AG columns.

## Texas session laws — PARTIAL-BY-ROBOTS (do not "fix" by fetching the PDFs)

`lrl.texas.gov` (Legislative Reference Bureau — the Texas bound session-law source) serves **two** `User-agent: *` groups. The first is `Allow: /`; the **second** disallows, verbatim:

```
Disallow: /*.doc$
Disallow: /*.txt$
Disallow: /*.pdf$
Disallow: /*.doc
Disallow: /*.txt
Disallow: /*.pdf
```

**The bound *General and Special Laws of Texas* volumes are exactly those PDFs.** So Texas session laws are **PARTIAL**: HTML pages permitted, PDF/DOC/TXT **off limits for `*`**.

This is a wildcard-group restriction — it binds every agent, including a truthfully-identified one — so it is **not** affected by the owner's advisory-robots decision, which concerned blanket `Disallow: /` files. Recorded explicitly so nobody later "fixes" the gap by fetching the PDFs. An alternative official route (Texas Legislature Online / `capitol.texas.gov`) should be **tested, not assumed**.

**Canonical illustration of the read-the-whole-artifact rule:** this exclusion was invisible to every earlier read of that file and appeared only when the complete wildcard group was dumped. A grep for the usual directives would never have surfaced it.
