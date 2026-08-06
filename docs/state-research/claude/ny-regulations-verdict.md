# New York regulations (NYCRR) — reliable-source search, verdict

**Date:** 2026-08-05 · Read-only from the VPS · Owner asked to pursue "other reliable sources" rather than accept the Westlaw block.

## Verdict: **no complete non-vendor source exists.** Partial assembly is possible; completeness is not.

## What was checked

| Candidate | Result |
|---|---|
| `govt.westlaw.com/nycrr` | 200 — **the official electronic NYCRR, and it is the vendor the owner excluded** |
| `data.ny.gov` dataset `jihn-js74` "NYCRR — Unofficial" | **Contains no data.** Non-tabular; a single external link to the unofficial online version. Attributed to Dept of State. `rowsUpdatedAt` = **Feb 2016**. A bookmark pointing back at Westlaw. |
| `dos.ny.gov/new-york-codes-rules-and-regulations-nycrr` | 404 |
| `dos.ny.gov/rulemaking` | 404 |
| `opengovernment.ny.gov/regulations` | 404 |
| `dec.ny.gov/regulatory/regulations` | ✅ **200, 69 law markers — agency self-publishes** |
| `tax.ny.gov` | ✅ 200, 20 law markers — agency self-publishes |
| `regs.health.ny.gov` | **403** |
| `dfs.ny.gov/legal/regulations`, `dol.ny.gov/laws-and-regulations` | 404 — paths wrong, may exist elsewhere |

## Why agency-by-agency cannot reach completeness

From the state's own dataset description: NYCRR is an **84-volume publication, supplemented semi-monthly**. Assembling it from agency websites means:

1. **Coverage is bounded by which agencies self-publish.** DEC and Tax do; Health 403s. Agencies that publish nothing leave permanent holes, and no index tells us which those are.
2. **No completeness oracle.** With no authoritative list of all 84 volumes' contents outside Westlaw, "did we get everything?" is unanswerable — the exact circularity this project has fought throughout.
3. **Currency is per-agency.** Semi-monthly supplements are consolidated *by the publisher*. Agency pages update on their own schedules, so a reassembled corpus has no single current-through date.
4. **Format is per-agency.** Every agency needs its own adapter — the expensive `index-scrape` archetype, ~N times.

## Recommendation

Treat NY regulations as **BLOCKED for canonical use**, exactly like California's CCR. If NY regs are needed:

- **Best option:** written request to NY Department of State for a bulk/XML NYCRR extract outside the Westlaw platform. Same ask as CA's Office of Administrative Law — worth making both in one effort.
- **Partial option:** ingest the agencies that do self-publish (DEC, Tax, others to be surveyed), labelled explicitly as **partial agency-sourced coverage, not NYCRR**. Only acceptable if the product never implies full regulatory coverage for NY.
- **Not acceptable:** a third-party mirror as canonical. That reintroduces the Vaquill dependency this whole effort exists to remove, and the state itself labels the online copy "unofficial".

## Pattern now confirmed across two large states
California CCR and New York NYCRR are both **vendor-locked to Thomson Reuters/Westlaw**. This is not a research gap — it is a structural feature of how those two states publish regulations, and it will not be solved by better crawling. Budget a permission/licensing track for it.

---

## ⚠️ REFRAMING — there is NO official electronic NYCRR at all (2026-08-05)

The owner supplied the Westlaw NYCRR landing page. Its own text changes the analysis:

> "Welcome to the newly enhanced site for an **unofficial** version of New York Codes, Rules and Regulations (NYCRR). This website is maintained by **Thomson Reuters under contract with the New York State Department of State**, which manages NYCRR."
>
> "**No representation is made as to the currency of this unofficial version, which should not be used for evidentiary or any other official purpose.** For any such purpose, please consult: **the official hardcopy NYCRR, which is available for purchase from Thomson Reuters**, and pertinent editions of the NYS Register published after the date provided at the end of each rule section."

**The official NYCRR is print-only.** Every electronic copy in existence — Westlaw's included — is *unofficial*. So the earlier framing ("Westlaw is the official source, therefore blocked") was wrong in an important way: Westlaw is not the official source either.

### What follows

1. **"Official source only" is unsatisfiable for NYCRR.** No electronic official version exists to obtain, at any price. The real choice is *which unofficial electronic copy*, plus how to track currency.
2. **Cornell LII is not categorically worse than Westlaw here.** Both are unofficial secondary reproductions. Westlaw's carries a browsewrap ToS and sits behind a bot challenge; Cornell's does not. Cornell remains a *secondary* source, but the gap between it and Westlaw is far smaller than assumed — because neither is authoritative.
3. **The state publishes the currency mechanism, and it IS officially reachable.** Each rule section carries the date of the last official hardcopy supplement; amendments after that date appear in the **NYS Register**. `dos.ny.gov/state-register` responds 200 from the VPS with issues through **June 2026**.

### Defensible architecture for NY regulations

| Layer | Source | Status |
|---|---|---|
| Base rule text | an unofficial electronic copy (Cornell or Westlaw) | **unofficial — must be labelled as such** |
| Amendment / currency tracking | **NYS Register**, `dos.ny.gov/state-register` | ✅ **official and reachable** |
| Authoritative fallback | printed NYCRR, purchasable from Thomson Reuters | not automatable |

This is precisely the workflow the State of New York instructs users to follow. It is defensible **only if the product labels NY regulation text as unofficial and surfaces the Register-derived currency date** — never presenting it as authoritative.

### Recommendation
Ingest the **NYS Register** now: it is official, reachable, weekly, and it is the currency layer for any NYCRR text we later add. Treat base NYCRR text as a separate decision requiring an explicit labelling policy. Do not present any electronic NYCRR as official, because none is.

## NY court rules — IP-blocked, not source-blocked
`nycourts.gov` returns **403 from the VPS on every path tested**, including `/rules/`, `/rules/trialcourts`, and `/rules/part-202-uniform-civil-rules-supreme-court-and-county-court` — all of which load fine in the owner's browser. This is an egress block on our address range, not a publication problem. `iappscontent.courts.state.ny.us/nyscef/live/legislation.htm` is reachable (200) but is a single informational page, not a rules corpus.
