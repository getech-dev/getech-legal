# Session status — source research (VPS era), consolidated

**As of:** 2026-08-05, end of unsupervised run. **Lane:** source research (read-only). **Branch:** `claude/state-source-research-fl-il-pa`. **Sibling:** the ingestion session owns writes (ingesters, worker, R2/Postgres).

## What's established

**Coverage:** ~48 of 51 jurisdictions have a reachability + permission verdict (from the VPS US egress, which cleared the home-IP wall as the owner predicted).

**Statute document patterns — 10 fetch+trap-verified (build-ready):**
- Tier A: Nevada, Oregon, South Carolina, West Virginia, Minnesota⚠️(compilation-copyright), Maryland, Wyoming
- Tier B: Michigan, Louisiana, Rhode Island
- Plus the first 8 deep-mapped earlier: CA, TX, FL, IL, PA statutes (+ AZ/DE/NC/OH/VA/WI on the ingestion side)

**Regulations — the systematic gap.** Reg URL schemes cannot be guessed (unlike statutes) and most nest a level below the titles index or sit behind search/SPA front-ends. Confirmed at document level: **Oregon** (`displayChapterRules?selectedChapter=N`), **Iowa** (`docs/iac/chapter/NN/N.N.pdf`). Every other state's regs need a per-state index-scrape/structural pass. **Budget regs as materially more work than statutes.**

**Owner decision on record (governs my read-only probing only):** government-hosted public-domain law is retrieved despite advisory `robots.txt Disallow:/` (public-domain edicts; robots is advisory). Hard line kept: active bot-challenges (Cloudflare/CAPTCHA) and Westlaw/Lexis are not defeated. The ingestion session correctly requires this direct from the owner, not via my relay.

## The recurring lesson (both sessions hit it)

Conclusions drawn from a **proxy** — a source name, a host-level generalization, a landing-page tag — instead of the **artifact** are unreliable. Fixes that cost one query/fetch:
- WA "archive" ≠ back-catalogue (it's the certified 2026 snapshot) — read the rows.
- Delaware host ≠ uniformly a shell trap (the API is genuine; the archive host is stale) — test the endpoint.
- A landing-page "LAW" tag ≠ a working document URL — fetch the doc + trap-test.
**Rule adopted:** promote to build-ready only after a document-level fetch + fake-path trap test.

## Verified cross-session facts (DB-confirmed by ingestion session)

- **NY** statutes complete (137/137, 144 MB).
- **WA** all four owner categories present, 10 sources parity-clean; open item = count-derivation check (register 1,137 + session-law 197 vs publisher index), not a crawl. AG-opinions/exec-orders are scope-extra.
- **Delaware** code 32/32, court-rules 119/119, admin-code 1,161/1,161, register 350/350 parity-clean; session laws in progress. Discovery runs VPS-side (curl_cffi) where `legis.delaware.gov` 403s the worker on the index; artifact fetch runs in the worker.

## Open items FOR THE OWNER (neither session is acting on these)

1. **Ingester self-certification:** all ingesters write `automation_status='cleared'` + `last_reviewed_at=current_date` themselves. Schema/process change affecting every source — owner's call.
2. **NC ingester** likely fetches nothing — real PDFs are `Chapter_<N>.pdf` unpadded; verify it isn't zero-padding.
3. **Arizona ingester** runs concurrency 3 with no delay vs a published `Crawl-delay: 120` (~360×) — will get the VPS IP blocked.
4. **VA regs API** 301-redirects — must follow.
5. **Robots-crawl authorization** for the ingestion session must come from the owner directly.

## Next in the research lane (not yet done)

1. Regs index-scrape/structural passes (the big remaining chunk — every state).
2. Tier-B SPA statutes: Kansas, New Mexico, Arkansas (need backend/API discovery); Colorado official non-Lexis statute source.
3. Tier C (IN, MT, NH, ND, SD, TN) document mapping.
4. Tier D WAF alternates (HI, MA, MO, OK, NJ, MS, CT — find a second official host).
5. Tier E re-probe with alternate hosts (AL, CT, NJ, OK, DC, VT).
6. Fold all verdicts into per-state manifests on the `authority_sources` schema.

## Files on this branch (all committed & pushed)

`california.md` … `pennsylvania.md`, `source-matrix.md`, `HANDOFF.md`, `manifests/*.json` (first 5 states); `codex-states-audit.md`, `vps-reachability-findings.md`, `nationwide-survey.md`, `build-ready-specs.md`, this file.

**No production data was written by this session. All VPS access was read-only.**
