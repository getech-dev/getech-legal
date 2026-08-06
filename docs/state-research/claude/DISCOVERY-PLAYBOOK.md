# Discovery playbook — the actual bottleneck

**Fetching is cheap. Working out a publisher's structure is the job.** Where an index is exposed, a state lands in minutes (SC 1,304 chapters, RI 2,761). Where it isn't, it is hours of probing. This file compresses what 14 states taught us so the next 37 cost less.

---

## The NONE-EXIST audit result — the denominator is real

Coverage is **41 of 408 category-slots (10%)**. I initially suggested that number was harsh, because some states may simply not publish some categories. **Probing the publishers disproved that.** Every category checked exists:

| State | Category | Publisher | Verdict |
|---|---|---|---|
| Nevada | AG opinions | `ag.nv.gov/Publications/Opinions/` | **EXISTS** |
| South Carolina | AG opinions | `scag.gov/opinions/` | **EXISTS** |
| Oregon | executive orders | `oregon.gov/gov/pages/executive-orders.aspx` | **EXISTS** |
| South Carolina | executive orders | `governor.sc.gov/executive-branch/executive-orders` | **EXISTS** |
| Nevada | constitution | `leg.state.nv.us/Const/NvConst.html` | **EXISTS** |
| South Carolina | constitution | `scstatehouse.gov/scconstitution/scconst.php` | **EXISTS** |

The 404s in that sweep (OR/RI/NC AG opinions, NV executive orders) were **my wrong URLs**, not absent categories — the same "404 is not evidence of absence" rule that applies to documents applies to whole categories.

**Conclusion: `NONE-EXIST` is rare. 10% is genuine coverage, not a counting artifact.** Do not use "the state probably doesn't publish it" to explain a gap without probing the publisher.

---

## Order of attack for a new state

**1. Look for bulk before crawling anything.** One artifact beats ten thousand.
 - Hits: California `pubinfo_2025.zip` (constitution + all codes + session data, 1.13 GB); Texas legislative FTP; Washington's certified annual RCW/WAC snapshots; Wyoming whole-title PDFs.
 - Misses cost little: Arizona has no bulk route (`/downloads/`, `/xml/`, `/data/` all 404/403), so the answer arrived in two minutes and justified 3.2 days of paced crawling.

**2. Read the FULL robots.txt before anything else.** Not a grep — the whole file.
 - Resolve the `User-agent: *` group; check whether the **target path** is disallowed for `*`.
 - A named-agent refusal is scoped to that agent and never means blocked.
 - There can be **more than one** `*` group: `lrl.texas.gov` has a permissive one followed by a second disallowing `/*.pdf`, `/*.doc`, `/*.txt` — exactly the documents wanted.
 - Record the published `Crawl-delay`. It is the budget, and it decides whether a state costs minutes or days.

**3. Find the publisher's own index — never enumerate if an index exists.**
 An index gives three things enumeration cannot: a completeness oracle, non-numeric ids, and parallelism (a known list can be fetched concurrently; a walk whose stop condition depends on the previous result cannot).

**4. Only then fetch, with a trap test that actually traps.**

---

## Where the index hides — ranked by how often it worked

| Shape | Example | How to find it |
|---|---|---|
| Plain HTML index | SC `title{N}.php`, RI `TITLE{N}/INDEX.HTM` | grep for `href` |
| **`<option>` labels, not links** | TX AG — all 18,837 opinions in per-year `<select>` blocks | grep for `<option`, not `href` |
| **HTML-entity-escaped attributes** | Wisconsin EOs — `href="` matched **0 links on a page holding 300** | decode entities before matching |
| **Inside the JS bundle** | Wyoming — the lazy-loaded Angular bundle hard-codes all 44 title URLs | fetch `main-*.js` and grep it |
| Publisher API | NY OpenLeg, DE register API | try `/api`, `wp-json`, `/sitemap.xml` |
| Sequence, no index at all | FL session laws `/{year}/{n}` | last resort — enumeration is the weak path |

**Three of those six are invisible to a naive `href` grep.** If a grep returns zero on a page that clearly has links, the query shape is wrong — not the page. That single mistake produced two false "JS-rendered" verdicts (Wisconsin, Texas AG index).

---

## Traps, in the order they have actually bitten

1. **HTTP 200 for fabricated ids** — Cornell serves the corpus root; Texas serves an SPA shell; Florida serves a chapter page. Status proves nothing.
2. **HTTP 404 for real documents** — wrong case (`O-5740` vs `o-5740`), wrong padding (`Chapter_1` vs `Chapter_01`). Absence proves nothing until the convention is confirmed.
3. **Non-numeric ids** — `NRS-233F`, `202.12a`, `1985/87b`. **Three states have shipped incomplete from this.** Never model an id as an integer.
4. **A "fake" that is real** — Wyoming `title99` is `TITLE 99 - NONCODIFIED STATUTES`. Verify the fabrication is absent before trusting the trap.
5. **A section index, not the corpus root** — NY court rules gave 22 of 114.
6. **"Full text" that is an index layer** — Wisconsin's register TOC is 5,439 chars of summaries; the instruments are in linked PDFs.

---

## Cost model, from measured runs

| Situation | Cost | Examples |
|---|---|---|
| Bulk artifact | minutes | CA, WA snapshots |
| Clean index, no crawl-delay | minutes–1 h | SC 1,304 · RI 2,761 · NV 835 |
| Index + published crawl-delay | hours–days | AZ EOs (10 s) · **AZ statutes 3.2 days (120 s)** |
| No index, third-party text only | **days–weeks** | NY/CA/TX regulations via Cornell at 10 s |
| Active WAF or vendor-only | not solvable by crawling | CA/NY regs official · AZ regs · FL courts · PA Code |

**The single biggest lever is the publisher's `Crawl-delay`,** and it is not negotiable. Arizona costs 3.2 days because azleg.gov asks for 120 seconds; that is the price of doing this properly.

**The second lever is a bulk-data request — but see the honesty note below before quoting it.**

### ⚠️ Correction: what is verified about the "bulk-data request" idea

I asserted several times that "three emails could replace weeks of crawling." That framing **overstated what I had checked**. Probing the agencies' own pages:

| Agency | Contact found | Bulk/records-request process found? |
|---|---|---|
| California OAL | ✅ `Staff@oal.ca.gov` (published on their CCR page) | ❌ **no** |
| New York Dept of State | ✅ `dos.dl.InetAdminRules@dos.ny.gov` (published on the NYCRR page) | ❌ **no** |
| Texas Secretary of State | ❌ **none found** — contact page exposes no address; PIR page 403s | ❌ **no** |

**Zero keyword hits** for "bulk", "open data", "records request" or "FOIA" across all pages checked.

**What is true:** two real published contact addresses exist, the material is public-domain government law, and the agencies plainly hold it in structured form (California's CCR and New York's NYCRR are both supplied to Thomson Reuters under contract; Texas's TAC sits inside an Appian portal).
**What is NOT established:** that any of them offers a bulk-data route, or that a request would succeed.

So it is a **reasonable ask worth one email**, not a known shortcut. Do not plan around it. The crawl is the path that is known to work; a request may improve provenance from unofficial to official, which is its real value — not speed.
