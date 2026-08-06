# Final verification checklist — failure-mode registry

**Purpose:** every one of these is a real failure observed in this project, where a corpus **looked correct and was not**. Run all of them against every source before declaring any state complete. Each entry gives the failure, how it manifests, and the concrete test that detects it.

**Why this file exists:** the common thread is that *the system reported success*. Not one of these produced an error. Status checks, run states and row counts all looked healthy. Only a targeted test caught them.

---

## A. Completeness illusions — the corpus looks whole but isn't

### A1. Partial index scope → false COMPLETE ⚠️ *most dangerous*
**Observed:** NY court rules seeded from `/rules/trialcourts` returned **22 artifacts, `COMPLETE-vs-publisher-index`, zero anomalies**. The real corpus is **112+ rules** across `chiefjudge` (#1–81), `chiefadmin` (#100–161), `trialcourts` (#200–221), Court of Appeals (#500–540) and Appellate Division (#600–1500). We captured a fifth and called it complete.
**Why it passes:** completeness is measured against *the index we chose*. A section sub-index is internally consistent, so every check succeeds.
**Test:** for each source, prove the seed index is the **root** of the corpus, not a section. Cross-check the count against an independent statement of size (a published volume count, a numbering range, a sidebar/nav listing sibling sections). Enumerate the publisher's own navigation and assert no sibling index was skipped.

### A2. Numeric enumeration misses non-numeric identifiers
**Observed:** Nevada NRS contains lettered chapters — `NRS-001A`, `NRS-233F`, `NRS-233G`, `NRS-623A`, `NRS-629A`. A `NRS-{n:03d}` template is **structurally incapable** of reaching them; the run finishes clean while omitting every lettered chapter.
**Test:** compare the retrieved id set against the publisher index's id set as **strings**, never as integers. Assert no index id is unmatched.

### A2b. Category overlap — the same law published under two taxonomies
**Observed:** New York's **court rules ARE NYCRR Title 22 (Judiciary)**. The breadcrumb makes it explicit: `NYCRR > tit. 22 > Subtitle A > Chapter II - UNIFORM RULES FOR THE NEW YORK STATE TRIAL COURTS > Part 200 > Rules Applicable to All Courts > § 200.1`. So the `court-rule` and `regulation` categories overlap for NY, and two independent crawls would ingest the same law twice under different `source_id`s and different provenance.
**Why it matters both ways:** duplication inflates coverage counts and can present the same rule twice in results; but the two copies are **not equivalent** — `nycourts.gov` is the court system publishing its own rules (authoritative, full text, 114 requests), while Cornell's Title 22 is an *unofficial reproduction* requiring thousands of section fetches at 1 req/10 s.
**Test:** before crawling a regulation corpus, check whether another category already covers part of it. Where two publishers carry the same law, prefer the **body that promulgated it**, and record the overlap explicitly so coverage is not double-counted.

### A2c. Hidden intermediate hierarchy level
**Observed:** NYCRR nests **Part → Subpart → Section** ("Rules Applicable to All Courts" sits between Part 200 and § 200.1), though the section URL stays flat. An extractor that only reads ungrouped links, or the first grouping, silently drops every section under later subparts.
**Test:** validate the inventory selector on a node known to have **multiple** child groupings before trusting the walk. This is A1 in a new disguise — a partial inventory that reports COMPLETE.

### A2d. Flat section URLs — a descendant filter drops 100% of the corpus
**Observed:** California CCR sections are **siblings of the title**, not descendants: `/regulations/california/1-CCR-250` sits alongside `/regulations/california/title-1`, despite belonging to a chapter deep inside it. A walker filtering children by "descendant of the parent path" would have dropped **every single California section** — and reported a clean run with zero errors.
**Test:** never assume URL depth mirrors document hierarchy. Confirm the section URL shape against a real leaf before building the walker, and assert a non-zero section count per container.

### A2e. A third index pane
**Observed:** Cornell pages carry `tab_default_1` (current), **`tab_default_2`** and `compare` (prior release). A slicer that only knew the first and last ran straight through the middle pane. Harmless today — it is an empty 505-byte shell — but it would silently absorb prior-release items as current.
**Test:** enumerate **all** panes and assert each is either consumed or explicitly ignored. Never slice between two known markers and assume nothing lies between.

### A3. Stale mirror vs current source
**Observed:** `archive.regulations.delaware.gov` stops at **June 2025**; the API host carries the current 350 register issues. An archive-only crawl misses 14 issues *and* still clears a naive `>=300` gate.
**Test:** compare the newest retrieved artifact's date against the publisher's latest published date. Any lag beyond one publication cycle is a stale-source alarm.

### A4. Stable-id collisions silently swallowed
**Observed:** Delaware AG had **8** same-number-same-date collisions; Delaware EO had **two distinct orders both filed `EO0016`** by the publisher while `/executive-order-17/` 404s. `ON CONFLICT DO NOTHING` discards the loser without a trace.
**Test:** assert `COUNT(DISTINCT stable_id) == COUNT(*)` per source. Any publisher numbering conflict must be recorded as an anomaly, never asserted as a number.

### A4b. Parity proves consistency, not correctness — and the duplicate check must be WITHIN source
**Observed:** `us-tx-court-rules` held **38 objects for 19 documents** — the same rules ingested twice under two identity schemes (`rule/<slug>` and `media/<cms-id>`). The parity audit **PASSED**: DB=38, R2=38, zero missing, zero extra, zero size mismatch. **A duplicated corpus is perfectly consistent.**
**Test:** assert `count(*) == count(distinct sha256)` **per source**, alongside stable-id uniqueness. Parity between DB and R2 is necessary and nowhere near sufficient.
**Second-order value — the flagged pairs are DATA, not just noise.** The 171 WA overlaps are evidence that **171 WAC rules were unchanged between the archive snapshot and the current edition**. That is versioning signal worth keeping: it tells you which rules are stable and lets you date a rule's last substantive change without diffing text. **Suppress the alert, keep the fact.**

**Important nuance — do NOT run this check across sources.** A corpus-wide sha256 comparison flagged 171 "duplicates" that are entirely legitimate: `us-wa-wac-archive` and `us-wa-wac-current` share bytes for every rule unchanged between the snapshot and the current edition. Identical content in a current corpus and an archive corpus is correct, not a defect. Scope the check to `group by source_id`.

### A5. `--limit` / truncation claiming completeness
**Observed:** a run stopped at 60 of 230 still reported `COMPLETE-vs-publisher-index`.
**Test:** any run with a limit, timeout, circuit-breaker halt or non-zero exit is `TRUNCATED`, never complete.

---

## B. Content illusions — the bytes are wrong but the status is 200

### B1. SPA shell served for every path
**Observed:** `statutes.capitol.texas.gov` returns **HTTP 200, `Content-Length: 250874`, a valid `ETag` and `Last-Modified`** for `/Docs/PE/htm/PE.1.htm`, `/Docs/CN/htm/CN.1.htm`, `/assets/codes.json` **and a fabricated `/Docs/ZZ/htm/ZZ.999.htm`** — all byte-identical. Delaware's `regulations.delaware.gov` does the same on `/AdminCode/*` and `/register/*` while its **API on the same host is genuine**.
**Test:** fetch a **fabricated** identifier and assert it differs from a real one. Identical `Content-Length` across unrelated paths is the tell. Trap-test is **per path family**, not per host.

### B2. ⚠️ CORRECTED — a trap whose "fake" is a REAL document
**What I originally recorded (WRONG):** that `wyoleg.gov/.../title99.pdf` was a fabricated id returning a real-looking 2.18 MB PDF, and that Wyoming was therefore untrappable.
**What is actually true:** **`title99` is a real Wyoming title** — extracting its text gives `TITLE 99 - NONCODIFIED STATUTES`. My config had picked a genuine document as its control. The trap test then correctly refused to run, and I misread that refusal as a property of the publisher. Genuinely absent ids return an 11 KB Angular HTML shell, so **magic bytes discriminate perfectly** and Wyoming was never untrappable.
**The real lesson, and it is sharper than the one I wrote:** a trap test is only as good as the fabrication. **Verify your "fake" is actually absent before concluding anything about the source.** A real document used as a control makes a healthy source look broken — and this entry sat in the checklist as fact until an independent build disproved it.
**Test:** derive the fake from a namespace the publisher demonstrably does not use (a magic-byte sweep over the id range establishes it), never by assuming a high number is unused. Confirm the fake's *absence* first, then use it.

### B1b. Fabricated identifier returns HTTP 200 + the corpus ROOT as a fallback
**Observed:** `law.cornell.edu` serves the root listing for invented section ids. `/1-NYCRR-99999.999` and `/1-NYCRR-app-99999` both returned **27,363 bytes, byte-identical to the root page**. Neither status nor byte-length distinguishes real from invented — and a trap test that only asserts `fake != real` can PASS while the corpus fills with root-page copies.
**Test:** the gate must be **semantic** — the fetched page's own title must NAME the identifier the URL claims (compare on alphanumerics only, so `202.12a` matches `§ 202.12-a`). Verify the gate rejects both a fabricated id **and** a container page posing as a section.

### B6. One publisher, multiple URL forms for the same corpus
**Observed:** Cornell NY Part 202 mixes three forms — `22-NYCRR-202.1` (93), `N-Y-Comp-Codes-R--Regs-Tit-22-SS-202.8-b` (2), and `.../part-202/section-202.70_v2` (1). A flat-pattern extractor found **67 of 96** and reported success.
**Test:** enumerate every list item in the index pane and classify each, rather than regexing one pattern. Count what the classifier could not place, and never discard it.

### B7. Effective-date versioned duplicates collide on the natural key
**Observed:** `§ 202.8-b` and `§ 202.70` each appear twice in one TOC — "[Effective until 7/7/2025]" and "[Effective 7/7/2025] version 2". A stable id derived from the § number collides and silently drops a version.
**Test:** derive stable ids from the **URL slug**, not the citation, and assert global uniqueness before fetching (see A4).

### B8. Non-conforming containers are real law
**Observed:** `/title-N/appendices` exists in **16** NY titles, plus `legal-interpretations` and `supervisory-policies-and-procedures` — real regulatory content whose slugs don't match the `{level}-{id}` convention a walker expects.
**Test:** adopt **record unknowns, never drop**. Anything the classifier cannot place is recorded for review, never silently discarded. Define containers permissively.

### B9. Two index panes — current vs prior release
**Observed:** each Cornell page carries `tab_default_1` (current quarterly release) and `compare` (prior release). Inventorying the wrong pane, or both, mixes superseded text into the current corpus.
**Test:** inventory the current pane only; record prior-pane-only ids as deltas, never as current content.

### B1c. HTTP 200 is not evidence of PRESENCE (the inverse trap)
**Observed:** Cornell LII returns **200 for a fabricated Texas rule**: `/regulations/texas/1-Tex-Admin-Code-SS-9-9999` → 200, 1,540 chars (a generic page), while a real section `/1-Tex-Admin-Code-SS-3-1` → 200, 2,707 chars. No 404 is ever issued.
**Why this matters:** we already hold the rule "a 404 is not evidence of absence." This is its mirror — **a 200 is not evidence of presence.** An ingester that treats status as truth records thousands of generic pages as law.
**Test:** presence must be established by content — length floor plus self-identification (the page names the identifier the URL claims). Status code is not an input to that decision in either direction.

### B1d. Substring matching inside a semantic gate
**Observed:** the self-identification gate tested whether the page contained section `125`, and matched the `1250` that appears when "Tit. 1, § 250" renders without a separator. A fabricated section would have passed its own authenticity check.
**Test:** match identifiers **exactly** (anchored `§`-number comparison), never by substring. A semantic gate built on `includes()` is not a gate.

### B1e. Non-numeric identifiers rejected as fake
**Observed:** Cornell publishes ids like `§ - NOTE FROM THE EDITORS`. A strict numeric regex classified these real documents as fabrications and would have discarded them — and on the word-id code path the title cross-check was silently skipped, so the gate was weaker precisely where it was most needed.
**Test:** the authenticity gate needs a path for non-numeric ids, and every path must run the full check. Assert the gate's own test suite covers each branch — this was caught only by a dedicated trap suite (11 cases, 0 network requests).

### B3. Filename case variance → phantom 404s
**Observed:** TX AG `1943/O-5740.pdf` → 200; `1943/o-5740.pdf` → 404. Case is **not uniform across eras**.
**Test:** probe casing **per partition** before bulk fetch. **A 404 during bulk fetch is not evidence of absence until the URL convention is independently confirmed.**

### B4. Padding assumptions
**Observed:** NC statutes are `Chapter_1.pdf` (**unpadded**); `Chapter_01.pdf` 404s. An ingester that pads fetches **nothing** while reporting success.
**Test:** verify padding against a live index entry, not convention.

### B5. Wrong document type at the endpoint
**Observed:** Delaware's `/preview` returns a **PNG page image**, not the PDF.
**Test:** assert `Content-Type` and magic bytes match the expected artifact type.

---

## C. Access-posture illusions

### C1. A source verdict is perishable
**Observed:** `legislature.mi.gov` was verified build-ready in the morning and served an **active CAPTCHA (error 426, byte-identical for real and fabricated names)** hours later — tripped by our own probing.
**Test:** every verdict carries `verifiedAt` plus its evidence (status, bytes, content-type, magic). Re-verify **immediately before a build**, not on a stale schedule. Treat verification itself as consuming a budget.

### C2. Block cause misdiagnosed
**Observed:** `nycourts.gov` 403s the VPS but serves the owner's machine — *and* 403s Node's `fetch` while serving `curl` **from that same machine with the same UA**. Two independent causes (IP range, TLS fingerprint) that both present as 403.
**Test:** before concluding "blocked", vary **egress** and **client** independently.

### C3. Named-agent refusal misread as a blanket refusal
**Observed:** a keyword-filtered read of `texasattorneygeneral.gov/robots.txt` concluded "no permissive wildcard". The **full** file has a permissive `User-agent: *` group; only ~20 named agents are refused. The filter written to make the file readable is what hid the answer.
**Test:** read the **whole** robots file, resolve the `*` group, and check whether the **target path** is disallowed for `*`. "Names ClaudeBot" alone never means blocked.

### C4. Wildcard restrictions hidden below the permissive group
**Observed:** `lrl.texas.gov` has **two** `User-agent: *` groups — the first `Allow: /`, the second disallowing `/*.pdf`, `/*.doc`, `/*.txt`, which is exactly the bound session-law volumes.
**Test:** parse **all** wildcard groups, not the first.

---

## D. Provenance and labelling

### D1. No official electronic version exists
**Observed:** the **official NYCRR is print-only**. Westlaw's copy — under contract with NY Dept of State — states it is *unofficial* and "should not be used for evidentiary or any other official purpose." California's CCR is likewise vendor-routed.
**Owner decision (2026-08-05):** ingest it, **labelled unofficial**, with a notice directing users to the printed copy — mirroring how Westlaw and Cornell warn.
**Test:** every regulation artifact for NY (and CA) carries an `official: false` flag and a user-facing notice. The product must never present it as authoritative. Currency is tracked via the **NYS Register**, which *is* official and reachable.

### D2. Self-certified permission status
**Observed:** all 16 ingesters write `automation_status='cleared'` **and** stamp `last_reviewed_at=current_date` themselves. The code that fetches certifies that it was allowed to.
**Test:** assert no ingester writes `cleared`. Promotion must be a separate reviewed act with a recorded reason.

### D2b. A status field an automated process can WRITE is a log line, not a permission record
**Observed:** corpus-wide, **25 sources are `cleared` and 14 are `candidate`** — and every one of the 25 was set by the ingester that fetched it. Worse than setting it once: the upsert re-asserted `automation_status='cleared'` and `last_reviewed_at=current_date` **on every single run**. So if a human reviewed a source, judged it unsafe and marked it withheld, the next crawl would silently flip it back to cleared with a fresh review date, and **nobody would see it happen.**
**The sharpest form of this:** the one Texas source marked `cleared` is `us-tx-court-rules`, whose own spec records *"txcourts.gov returned 403 earlier today and now returns 200 — posture is time-varying, re-verify before each build."* The only source claiming settled permission is the one documented as unstable.
**Test:** a crawler must neither grant nor revoke a human judgement. INSERT `candidate`; **`ON CONFLICT` must not touch `automation_status` at all**; and a crawl must never write `last_reviewed_at`, because a crawl is not a review. Assert no ingester can raise a status.

### D3. Coverage vs existence — hallucination by omission
**Observed:** WA has 821 AG opinions; DE had zero. "No Delaware AG opinions on X" reads as an answer.
**Test:** every state × category carries an explicit coverage state — `INGESTED / SOURCE-VERIFIED / SOURCE-CANDIDATE / BLOCKED / NONE-EXIST`. **Only a sourced `NONE-EXIST` may surface to a user as "there are none."**

---

## E. Method failures (how *we* got things wrong)

### E1. Reading a proxy instead of the artifact
Four instances: a host-level generalisation from testing only HTML routes; inferring corpus contents from a **source name** (`us-wa-rcw-archive` is a certified 2026 snapshot, not back-editions); a **keyword-filtered** robots read; and grepping for `href`/PDF patterns when the Texas AG inventory lives in `<option>` **labels**.
**Rule:** when a finding gates a build decision, read the **whole artifact**, and make sure the query shape can see the answer.

### E1b. A stale LABEL used to overturn a correct VERDICT
**Observed:** `us-ri-statutes` and `us-sc-code` carried summaries reading **both** `COMPLETE-vs-publisher-index` **and** `inventory_source: enumeration` — an apparent self-contradiction. An audit concluded the completeness claim was unearned and moved to downgrade both.
**The verdict was right and the label was wrong.** Both configs have `levels[1].source == "index"`, so both were genuinely index-derived at *both* levels. The `inventory_source` field in that runner build only inspected `cfg.inventory` and ignored `cfg.levels`, so it printed "enumeration" for a two-level index walk. The bug was in the label, fixed later.
**Verified from the publisher, not the config:** summing chapters across every SC title index gives **1,304**; the corpus holds **1,304 objects, 1,304 distinct**. Exact match, independently derived.
**Test:** when a record contradicts itself, determine **which half is stale** before acting on either. Re-derive the fact from the source — here, from the publisher's own index — rather than trusting whichever half is more alarming. Downgrading a correct corpus is a real cost, not a safe default.

### E2. Abandoning verified evidence under peer confidence
`texas.md` correctly recorded the permissive wildcard. When a confident correction asserted BLOCKED, that verified finding was dropped **without re-reading it**.
**Rule:** when someone corrects a finding you verified, re-read your evidence before adopting the correction.

### E3. Tool misreporting its own confidence
Three in one run: `--limit` truncation claiming COMPLETE; unrendered `{API_KEY}` in a trap URL returning 400 and the guard **blaming the source for our bug**; `api-paginated` scored `UNVERIFIED-no-index` despite being index-derived.
**Rule:** a guard that blames the source must first prove the fault isn't ours.

### E6. Concurrent agents on one worktree, branch and host
**Observed:** several agents shared a VPS, git worktree and branch overnight. They committed between each other's commits, **deleted staging out from under three running promotions**, re-launched each other's configs as **duplicate crawls**, and produced 38 corpus rows for 19 Texas documents (same sha256, different `stable_id`, so the unique index could not catch it). No data was lost, **but publishers were crawled twice** — real external cost from purely internal disorder.
**Test:** one writer per resource. Give each agent its own worktree, a distinct source set, and a lock on any shared staging path. Before launching a crawl, assert no other process holds that source. Treat "publishers crawled twice" as a defect of the same severity as a data error — it spends someone else's bandwidth and reputation, not just ours.

### E5. A supervisor that restarts into a deterministic failure is a hammering machine
**Observed:** one 1967 Texas AG opinion (`1967/M-0016.pdf`) 404s under its partition's filename convention. The ingester threw, aborting all 18,837 items; the supervisor faithfully restarted it into the same wall **seven times**, each round re-verifying the same 31 objects and dying again — against a rate-limited state AG server. **This is the Michigan lesson in a different costume:** our own retry behaviour, not the publisher, generating the load.
**Diagnostic signature, worth memorising:** a run table showing `failed` with **`downloaded=0` and `unchanged>0`** means *restarting into a deterministic failure*, not a flaky network. Progress would move `downloaded`.
**Test:** supervisors restart only on **non-deterministic** exits. A single unreachable document must not abort a corpus — record per-item failures, skip them, and fail the run only if the failure *rate* exceeds a threshold (2% default). That way one bad document is survivable while a systematically wrong URL convention still surfaces loudly.

### E4. Faster is slower past the WAF threshold
Delaware: 1 req/s → **0.87/s** effective (9 throttles); 2 req/s → **0.79/s** (16 throttles, each 403 costing a 30 s backoff).
**Rule:** tune pacing on **end-to-end completion rate including backoff**, never request interval. A rising throttle count means slow down, not retry harder.

---

### A7. Trailing-letter identifiers — A2 recurring on a third state
**Observed:** Wisconsin numbers ten executive orders with a trailing letter (`1969/12a`, `1985/87b`, `1986/112a`…). A numeric extract could not reach them, so the source sat **in production at 1,859 objects reporting `COMPLETE-vs-publisher-index` with zero anomalies** while ten orders were absent. Confirmed against the database — no `stable_id` in that source ended in a letter — rather than inferred. Fixed to 1,869.
**This is the third state hit by the same shape:** Nevada `NRS-233F`, Texas AG `202.12a`, Wisconsin `1985/87b`.
**Test:** never model an identifier as an integer. Extract it as a string from the publisher's index and compare as a string. Assume every corpus has lettered, suffixed or otherwise non-numeric ids until the publisher's own index proves otherwise.

### D4. "Full text" that is an index layer
**Observed:** Wisconsin's `register_toc` is labelled *full text* by the publisher, but is 5,439 characters of table-of-contents and summaries; the actual filed instruments live in linked PDFs (one sampled at 721 KB). A single-pass build would have produced ~300 artifacts, **passed every integrity check, and reported COMPLETE while holding no filed instruments at all.**
**Test:** before building, sample a leaf and ask whether it contains the *instrument* or a *description of* the instrument. Compare a leaf's byte size against a linked document's. A publisher's own label is not evidence of depth.

## ⚠️ Integrity is not coverage
The corpus-wide audit passes at **42 sources, 0 failures** on A4/A4b. That proves every object is present, unique and byte-consistent between DB and R2. **It does not prove anything is complete.** Wisconsin executive orders passed that identical audit at 1,859 objects while ten orders were missing. Coverage can only be proven against the publisher's own inventory, per source, per category.

## Final gate — a state may be called complete only when, for every category:

1. Seed index proven to be the corpus **root** (A1)
2. Retrieved id set matches index id set **as strings** (A2)
3. Newest artifact within one publication cycle of the publisher's latest (A3)
4. `COUNT(DISTINCT stable_id) == COUNT(*)` (A4)
5. Run untruncated, exit 0, no circuit-breaker halt (A5)
6. Fabricated identifier fails a **semantic** assertion (B1, B2)
7. Casing and padding confirmed against a live index entry (B3, B4)
8. Content-type and magic bytes match expectation (B5)
9. Verdict carries `verifiedAt` + evidence, re-verified before build (C1)
10. Full robots parsed, **all** wildcard groups, target path checked (C3, C4)
11. Provenance flag set; unofficial sources labelled (D1)
12. `automation_status` not self-certified (D2)
13. Coverage state explicit; `NONE-EXIST` only when sourced (D3)
