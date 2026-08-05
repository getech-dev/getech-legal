# Handoff — state primary-law source research (CA, TX, FL, IL, PA)

**Research date:** 2026-08-05
**Researcher:** Claude
**Branch:** `claude/state-source-research-fl-il-pa`
**Worktree:** `C:\Users\Ife\Desktop\getech-legal-claude` (isolated — see [Coordination](#coordination-incident) below)

**No ingestion was performed. No production system, VPS, Coolify instance, R2 bucket, database, secret or environment file was accessed at any point.** Work consisted of read-only HTTP/FTP requests to public government sites, local repository reads, and writing the files listed below.

---

## ⚠️ SCOPE REVISION — 2026-08-05 (read first)

Scope was narrowed by the project owner **after** this research was completed: **statutory law, regulations and statewide court rules only.** Case law is served by CourtListener.

| | Categories |
|---|---|
| **IN SCOPE (6)** | constitution · statutes · session laws · regulations · register · court rules |
| **OUT OF SCOPE (3)** | case law · AG opinions · executive orders |

Session laws and the register are retained because statute versioning and regulation effective-dating depend on them.

**Revised in-scope tallies — authoritative, superseding the all-nine numbers below:**

| State | cleared | candidate | withheld | In-scope cleared categories |
|---|---|---|---|---|
| California | 4 | 1 | 1 | constitution, statutes, register, court rules |
| Texas | 2 | 4 | 0 | session laws, register |
| Florida | 2 | 3 | 1 | session laws, administrative code |
| Illinois | 1 | 5 | 0 | court rules |
| Pennsylvania | 0 | 4 | 2 | none |
| **Total (30)** | **9** | **17** | **4** | |

**Narrowing scope did not make any state ready.** It removes 15 category-investigations from the denominator; every state still has at least one unresolved in-scope category. California is closest at 4 of 6.

**Two things changed as a consequence:**
1. Illinois's best first source moves from appellate opinions to **court rules** — its only cleared in-scope category.
2. Florida loses one cleared category (AG opinions) and Illinois loses two (opinions, executive orders), so the practical picture is thinner than the original nine-category tallies suggested.

**Nothing was deleted.** No artifacts were ever downloaded for any category, in or out of scope, so there is no stored corpus, no R2 object and no database row attributable to this research. Out-of-scope sections are retained as marked reference material and must not be ingested.

---

## Bottom line (original nine-category assessment — superseded above for scope, still accurate per category)

**0 of 5 states are READY-FOR-IMPLEMENTATION.** All five are **PARTIAL**.

| State | cleared | candidate | withheld | Verdict |
|---|---|---|---|---|
| California | 4 | 4 | 1 | PARTIAL |
| Texas | 2 | 7 | 0 | PARTIAL |
| Florida | 4 | 3 | 2 | PARTIAL |
| Illinois | 3 | 6 | 0 | PARTIAL |
| Pennsylvania | 0 | 7 | 2 | PARTIAL |
| **Total** | **13** | **27** | **5** | **45 categories** |

No state has an official source, a defensible retrieval method, a completeness-verification method **and** a currency policy across all nine categories. Not one is close enough to round up.

---

## 1. States investigated

California, Texas, Florida, Illinois, Pennsylvania — nine categories each, investigated separately: constitution, codified statutes, session laws, administrative code, administrative register, statewide court rules, executive orders, Attorney General opinions, appellate opinions.

**Washington and New York were not touched** — not researched, not fetched, not edited, not referenced as sources. They are Codex's lane.

## 2. Categories confirmed per state

**California (4):** constitution, statutes, administrative register, court rules.
**Texas (2):** session laws, administrative register.
**Florida (4):** session laws, administrative code, executive orders, AG opinions.
**Illinois (3):** court rules, executive orders, appellate opinions.
**Pennsylvania (0).**

"Confirmed" means publisher identified, entry point fetched, robots.txt retrieved and read, permission assessed, completeness method defined and rate limit proposed. **It does not mean the source was downloaded or the method executed** — see [Adversarial review](#adversarial-review), item 5.

## 3. Missing categories

| State | Missing | Cause |
|---|---|---|
| CA | session laws (bound volumes), executive orders (historical), AG opinions, case law (historical) | 1 unsourced, 1 page 403, 1 host unreachable, 1 vendor-published |
| TX | constitution, statutes, admin code, court rules, executive orders, AG opinions, case law | 1 SPA-hidden endpoint, 1 robots ambiguity, 1 unfetched, 4 host blocks |
| FL | constitution, statutes, administrative register | 2 host unreachable, 1 archive index HTTP 500 |
| IL | constitution, statutes, session laws, admin code, register, AG opinions | 5 on one unreachable host, 1 unfetched |
| PA | constitution, statutes, session laws, court rules, executive orders, AG opinions, case law | 5 host blocks, 1 index not located, 1 unfetched |

## 4. Permission blockers

**Hard — publisher prohibits or a vendor owns the channel (5):**

| Source | Category | Evidence |
|---|---|---|
| `govt.westlaw.com/calregs` | CA regulations | OAL contracts CCR publication to **Barclays, a Thomson-Reuters division**; robots.txt itself returns **HTTP 403** behind a Cloudflare bot challenge. OAL disclaims authenticity of every other copy, so no mirror can substitute. |
| `flcourts.gov` | FL court rules | `User-agent: * / Disallow: /` then a 14-bot allowlist. |
| `supremecourt.flcourts.gov` | FL case law | Byte-identical policy. |
| `pacodeandbulletin.gov` | PA regulations | Wildcard `Disallow: /`; Googlebot barred from `/Display/pacode`; **`node-spider` and `HeadlessChrome` named and blocked**. |
| `pacodeandbulletin.gov` | PA register | Same file. |

**Soft — permission unclear, needs a human yes (notable):**

- `texreg.sos.state.tx.us` (TX admin code) — **no `User-agent: *` rule exists**, so a generic agent is not technically disallowed, but every major search and AI crawler is named and blocked. Proceeding on a "you didn't list me" theory is defensible on paper and hostile in practice.
- `texasattorneygeneral.gov` — wildcard permits, but **`ClaudeBot` is explicitly `Disallow: /`**. The only crawl-delay expressed anywhere in that file is **40 seconds**.

**Data-use restrictions that survive permission:**
- `flgov.com` and `lrl.texas.gov` both serve `Content-Signal: search=yes,ai-train=no,use=reference`, and both state that accessing the site constitutes agreement. **`ai-train=no` must be enforced as a stored per-artifact flag**, not a note in a document. Retrieval and citation are permitted; training is not.

## 5. Best first ingestion source per state

| State | Source | Why |
|---|---|---|
| CA | `https://downloads.leginfo.legislature.ca.gov/pubinfo_2025.zip` | Public domain by statute (Gov. Code 10248); host serves **no robots.txt** (404); constitution + all codes + bill data in one artifact |
| TX | `ftp://ftp.legis.state.tx.us/bills/<session>/` | **The only source in the study where the publisher affirmatively directs data services to an automated channel**; has a `history.log` change feed |
| FL | `https://laws.flrules.org/<year>/<chapter>` | State PDFs, dense chapter numbering, publisher-stated `Crawl-delay: 10` |
| IL | `https://www.illinoiscourts.gov/top-level-opinions/` | Permissive robots + an **anticipated-opinions list** usable as an independent completeness oracle |
| PA | **none** | Every reachable PA source is prohibited or was never located. Nominating one would be fabrication. |

## 6. Proposed sequence checks (not counts)

**No fixed artifact counts are proposed for any open-ended series.** Where a count appears anywhere in these files it is a dated observation, not a target.

| Series | Check |
|---|---|
| CA Notice Register | Dense `NN-Z` within each year **and** every Friday maps to one issue (two independent checks) |
| CA executive orders | Dense sequence within each administration's prefix (`N-…`, `B-…`) |
| CA opinions | Per-court-day reconciliation against the daily filing list; sequence checks do not apply |
| TX session laws | Dense 5-digit bill suffix per bill type, **plus** reconciliation against `passed.htm` / `signedbygov.htm` / `vetoedbygov.htm` |
| TX Register | Dense issue number per volume **and** every publication week maps to one issue |
| FL session laws | Chapters `1..N` dense; retrieve upward until two consecutive 404s; assert set equals `1..max` |
| FL AG opinions | `AGO YYYY-NN` dense per year; annual index count must equal retrieved count |
| FL register | **No method exists** — ids are opaque, archive index returns HTTP 500 |
| IL executive orders | `YYYY-NN` dense per year |
| IL opinions | Reconcile against the **anticipated-opinions** list |

**Freshness deadlines** are recorded per category in each state file. Where a series is irregular (executive orders, AG opinions), the deadline is set on *checking*, not on publishing — alerting on "no new document" would fire constantly and teach everyone to ignore it.

## 7. Sources requiring human contact

Ordered by unlock value:

1. **California Office of Administrative Law** — will OAL provide an XML/bulk CCR extract outside the Westlaw platform? Without this, California regulations have **no compliant official source** if Vaquill is dropped. Highest-value single conversation in this study.
2. **Texas Secretary of State (Texas Register section)** — written confirmation for automated TAC retrieval. Low-risk ask; converts Texas's best regulatory source to genuinely cleared.
3. **Florida Courts / State Courts Administrator** — permission for court rules and opinions; currently blanket-prohibited.
4. **Pennsylvania Legislative Reference Bureau** — permission for the Pennsylvania Code and Bulletin; closes two categories at once.
5. **Texas Legislative Council** — is `ftp://ftp.legis.state.tx.us/statutes/` (directory exists, lists empty) meant to be populated? If yes, it likely resolves Texas constitution + statutes outright.

## 8. Exact files created

All under `docs/state-research/claude/` on branch `claude/state-source-research-fl-il-pa`:

```
california.md
texas.md
florida.md
illinois.md
pennsylvania.md
source-matrix.md
HANDOFF.md
manifests/california.json
manifests/texas.json
manifests/florida.json
manifests/illinois.json
manifests/pennsylvania.json
```

**No existing file was modified.** `docs/us-state-authority-source-matrix.md`, `docs/us-state-authority-operations.md`, `docs/prompts/us-state-law-crawl-handoff.md`, all migrations, all worker code and all package files are untouched.

## 9. Tests and validation performed

**JSON validation** — all five manifests parsed with `JSON.parse` and checked programmatically for: exactly 9 categories, no duplicates, no missing categories, every `corpus_type` within migration 007's nine values, every `automation_status` within 006's four values.

```
california.json      PASS  cleared=4 candidate=4 withheld=1
florida.json         PASS  cleared=4 candidate=3 withheld=2
illinois.json        PASS  cleared=3 candidate=6 withheld=0
pennsylvania.json    PASS  cleared=0 candidate=7 withheld=2
texas.json           PASS  cleared=2 candidate=7 withheld=0
```

The first run **failed** — `california.json` was authored before I found Codex's schema and used my own field names. It was migrated mechanically (`id`→`corpus_type`, `permission_status`→`automation_status`) and re-validated. Recording the failure because a validation that never fails is not evidence of anything.

**Live observations** — robots.txt retrieved verbatim from 20+ hosts; MD5 identity test proving the Texas SPA decoy; HTTP header inspection on `laws.flrules.org` and `statutes.capitol.texas.gov`; FTP root and acceptable-use retrieval; PDF README read directly for the California schema.

**Not performed:** no artifact was downloaded, no adapter was written or run, no ingestion, no database write, no R2 access.

---

## Adversarial review

Deliberate attempt to find what is wrong with the work above.

**1. Several completeness checks are circular, and I have separated them.** A check that enumerates a TOC from a publisher and then confirms the publisher serves those items proves only internal consistency — if the publisher omits a chapter from both, the check passes. **Genuinely independent** checks are: TX session laws (`passed.htm` is generated separately from the bill-text tree), IL opinions (anticipated-opinions is a different page with different provenance), CA Z-Register (calendar Fridays are external to the publisher), FL session laws (chapter PDFs name their originating bill, checkable against the legislature). **Self-referential and therefore weak:** CA statute TOC reconciliation, CA/IL court-rule enumeration, TX TAC hierarchy walk. Those are labelled but should not be trusted as proof of completeness.

**2. Nine categories may not be the whole of "primary law."** Not covered by the schema or this research: emergency/temporary rules, agency declaratory rulings and guidance, uncodified session law, local and municipal codes, intermediate and local court rules, jury instructions, ethics opinions, and pending constitutional amendments. Several are arguably primary authority. **The nine-category frame was given to me and I did not challenge it until now** — worth a decision before the schema hardens, since `corpus_type` is a CHECK constraint and widening it later means another migration.

**3. My `cleared` labels are weaker than the nationwide matrix's `CLEARED`.** That bar requires publisher confirmation; I have publisher confirmation for exactly **one** source (Texas FTP). Loading my 13 `cleared` rows into `authority_sources` as-is would overstate 12 of them. This is called out at the top of `source-matrix.md` and I am repeating it here because it is the most likely way this research gets misused.

**4. 20 of the 27 `candidate` rows exist only because hosts blocked this environment.** Eleven hosts refused: `oag.ca.gov`, `txcourts.gov`, `gov.texas.gov`, `lrl.texas.gov`, `leg.state.fl.us`, `ilga.gov`, `ilsos.gov`, `palegis.us`, `palrb.us`, `pacourts.us`, `attorneygeneral.gov`. Two returned identically-formatted WAF denials, suggesting one vendor blocking one address range. **Most are probably fine from a normal network — but "probably" is not evidence, so they are recorded as unresolved rather than assumed good.** A re-run from an ordinary connection is the single highest-yield next action and would likely move more categories than any amount of further analysis.

**5. Nothing here has been executed end-to-end.** Every retrieval method is *proposed*. No adapter exists, no artifact was fetched, no completeness check has ever run against real data. The Texas SPA trap is precisely the kind of failure that only appears when you actually try — and I found it only because I checksummed responses rather than trusting HTTP 200. **Assume other traps of that shape remain undiscovered in the sources I could not test.**

**6. Two claims rest on search-result summaries rather than fetched pages** and are flagged in place: the California State Library EO database coverage (page returned 403) and the LexisNexis Official Reports contract. Neither should be relied on without verification.

**7. I did not verify current officeholders except where stated.** California's governor and Florida's Attorney General were read from live pages on 2026-08-05. Texas, Illinois and Pennsylvania officeholders are **deliberately absent** — I could not reach those sites and will not supply names from memory.

---

## Coordination incident

Recorded because it affects the integrity of this branch.

During this session, `claude/state-source-research` — the branch name I was instructed to use — was **created by me at `d7b0405`, then moved to `d3876b4` and pushed to `origin` by another agent working in the same checkout.** The shared working tree also had my three completed files sitting untracked while Codex committed unrelated work around them.

Resolution: an isolated `git worktree` at `C:\Users\Ife\Desktop\getech-legal-claude` on **`claude/state-source-research-fl-il-pa`**. Deliverables were copied there, verified byte-identical by MD5, and removed from the shared tree so they could not be swept into another agent's commit.

**Recommendation: never run two agents in one working tree.** Give each its own clone or worktree. The near-miss here was silent and would have been hard to attribute after the fact.

---

## Next actions, ranked

1. **Re-run the eleven blocked hosts from an ordinary network.** Highest yield by a wide margin — potentially converts ~20 candidate rows.
2. **Capture the Texas statutes download endpoint** with browser devtools open. One session; unblocks two categories.
3. **Send the five human-contact requests**, starting with California OAL.
4. **Decide whether `cleared` requires publisher confirmation**, then re-label accordingly before anything loads into `authority_sources`.
5. **Decide whether nine `corpus_type` values are sufficient** before migration 007 lands.
6. **Build the content assertion into the adapter contract** — retrieved documents must be verified to contain their own identifying heading. Texas proves an HTTP 200 with a valid ETag can still be worthless.
