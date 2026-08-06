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
