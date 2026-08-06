# Staging run status — archetype runner

**Date:** 2026-08-05 · **Target:** `/srv/getech-staging` on the VPS. **No production R2 or Postgres writes.**
**Lane:** states outside the ingestion session's scope (it owns Delaware + Texas).

## Staged (real law, content-asserted, trap-tested)

| Source | Artifacts | Bytes | Inventory | Completeness |
|---|---|---|---|---|
| `us-nv-nrs` | 5 | 780 KB | enumeration | **unverified** |
| `us-fl-session-laws` | 3 | 515 KB | enumeration | **unverified** |
| `us-sc-code` | 4 | 252 KB | index (titles) | partial — 2 gaps flagged, SC numbering genuinely non-contiguous |
| `us-or-ors` | 8 | 1.13 MB | enumeration | **unverified** — 1 gap (ors006) |
| `us-ri-statutes` | 6 | 30 KB | enumeration | **unverified** |
| **Total** | **26** | **2.9 MB** | | |

Every artifact passed its content assertion and every source passed its trap test before bulk retrieval. **These are real statutes, not shells.**

## ⛔ Wyoming — refused by the trap test (correctly)

`wyoleg.gov/statutes/compress/title99.pdf` — a **fabricated title** — returns **HTTP 200, `application/pdf`, 2,177,272 bytes**, distinct from `title01.pdf`. Not a shell (bodies differ), but a fabricated identifier still yields a real-looking document.

**Consequence:** on this host neither a 404 nor a content assertion can distinguish a real title from an invented one. An enumerator would ingest `title99`, `title100`… as Wyoming statutes and report success. The runner **refused to start** — `TRAP TEST FAILED: fake path passes content assertion`.

**Status: SOURCE-CANDIDATE, not build-ready.** Wyoming requires an authoritative title list. `StateStatutes/StatutesConstitution` returned 200 but exposes no `title{N}.pdf` links in raw HTML (JS-rendered or a different link shape), so the index still needs discovering.

**This validated the index-first rule within an hour of adopting it.** It is the strongest evidence yet that enumeration-with-404-as-stop is unsafe as a default.

## ⚠️ Honest limitation on the 4 "unverified" rows

NV, FL, OR and RI ran in **enumeration** mode — no publisher index was configured, so their stop condition was consecutive 404s. Under the ordering rule now in force that is the *weak* path:

- The retrieved artifacts are genuinely real law (content-asserted).
- The **completeness claim is unsupported.** An early wrong-convention 404 could have truncated a partition silently, and Oregon's `ors006` gap cannot be called "absence" versus "wrong convention" without an index.

**These must not be promoted past staging until an index-derived inventory exists for each.** Recorded as `INGESTED-STAGING` with completeness `unverified`, never as complete.

## Next
1. Discover index inventories for NV, OR, RI, WY, FL (the ORS page and WY statutes page are JS-rendered — needs the backing endpoint, same class as the TX AG `<option>` labels I originally missed).
2. Re-run each with `inventory.source = "index"` and compare counts against the enumerated runs; any difference is a silent truncation caught.
3. Only then consider promotion beyond staging.
