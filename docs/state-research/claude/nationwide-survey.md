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
