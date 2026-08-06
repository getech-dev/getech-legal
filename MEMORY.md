# Decision log

Newest first. Format: what was decided / why / what was rejected and why.
Never contradict an entry here without flagging it first.

---

## 2026-08-06 — The corpus moves to VPS disk; the product runs on the open snapshot

**Decided (Ife).** Two separate things, deliberately decoupled.

**1. Storage moves off R2 onto the VPS disk.** 22.4 GB and growing, none of it
read by anything yet, all of it billed per byte. It now lives at
`/var/lib/getech-authority/<object_key>`, bind-mounted into a sidecar container
`getech-authority-store` at `/authority-store`. The object key is UNCHANGED, so
`authority_raw_objects` still resolves without a database rewrite — the key was
always relative, only its root moved. 119 GB free against a 22 GB corpus.

*Rejected: deleting any of it.* The published snapshot carries statutes and
constitutions only. Session laws, registers, executive orders and AG opinions —
including the two largest holdings, `us-wa-register` (8.9 GB) and
`us-tx-ag-opinions` (3.7 GB) — exist nowhere else and would cost hundreds of
hours of deliberately-slow re-crawling. Storage is cheap; that corpus is not.

*Rejected: redeploying the Coolify worker to add a mount.* It has no mounts, so a
rebuild would destroy `/staging` (3.3 GB mid-promotion) and the 40 ingest scripts
that exist only inside the container. A sidecar costs nothing and touches
neither.

**2. The product runs on `vaquill/open-us-law`, not on this corpus.** 1.98M
statute sections across 52 jurisdictions, section-level, CC BY 4.0, with
Apache-2.0 scrapers. Our own corpus reaches 20 jurisdictions at artifact
granularity and would need a parser per publisher to be section-addressable. One
scraper family and one schema beats 55 bespoke ingesters.

**Two things verified rather than assumed** (6 Aug 2026): the mirror at
`oss-data-us.vaquill.ai` answers HTTP range requests (`206 Partial Content`), so
Parquet can be queried in place without downloading — right for evaluation,
wrong for serving, because it puts a third party's bucket in the request path.
And the scrapers are runnable per jurisdiction, so the quarterly cadence is their
publication schedule, not our ceiling.

**Ordering rule, recorded because it is easy to get wrong.** The R2→disk mirror
must complete BEFORE the live crawls are switched to disk. The ingester's resume
path verifies every already-recorded artifact against the store before skipping
it; switch first and each one reads as missing, trips `MAX_FAILURE_RATIO`, and
kills a healthy run.

**3. The two corpora swapped storage, on purpose.** The 1.19 GB snapshot went to
R2 (`getech-legal/open-us-law/v2026.07/`, 106 files, every one SHA256-verified
on arrival); the 22.6 GB crawl corpus went to VPS disk. Cost follows use, not
size: the snapshot serves lawyers, the crawl corpus is read by nothing yet.

**4. Scrapers vendored and scheduled.** `/opt/open-us-law` at `c7270a8`, plus a
tarball beside the data. `cron 0 4 1 * *` pulls the repo and re-verifies the
snapshot monthly. Snapshots are quarterly, so most runs are an integrity check —
which is the intent. New versions land in their own directory; promoting one is
a separate act.

**Correction to the 2026-08-05 Texas entry.** `ftp.legis.state.tx.us` does NOT
time out — it answers from both the VPS and a UK connection. It is still useless:
`/statutes/` is empty and `/pub/<code>/html/` holds zips dated 2006-2007.
Reachable and twenty years stale is a different rejection from unreachable, and
the next person should not re-test it for the wrong reason.

**Latent bug found and fixed.** `supervise-ingest.sh` built its `docker exec`
arguments by word-splitting the env file, so any value containing a space
(`PUBLISHER=Office of the Attorney General of Texas`) made docker read `of` as a
container name. It never surfaced because the long backfills were started by
hand and the supervisor had never actually had to restart one. Now built as a
bash array. Also observed: TWO `promote-staging.mjs` processes running against
`us-md-statutes` concurrently (08:31 and 09:55) — the double-writer hazard the
supervisor guard exists to prevent, left running rather than killed mid-flight.

**5. Executed 6 Aug 2026, 11:08 UTC.** R2 `authority-index/us-state/` is now
**0 objects**; 78,925 objects / 22.84 GB deleted after each one was individually
re-checked against its copy on disk immediately before deletion. `kept: 0`,
`refusedScope: 0`. R2 under `getech-legal/` now holds 107 objects / 1.19 GB —
the snapshot, and nothing else. Disk corpus: 24 GB, still growing.

**6. `promote-staging.mjs` patched and the stranded staging landed.** Same
`AUTHORITY_FS_ROOT` switch as the manifest ingester, and the script is now in
git instead of only inside a container. Staging itself was moved from the old
worker's writable layer (where a redeploy would have destroyed it) onto the
mounted disk at `/var/lib/getech-authority/_staging`, which is also what made it
reachable from the sidecar. Promoted with `safe_to_delete_staging: true`:
us-md-statutes +20,161, us-wv-code +7,931, us-ny-executive-orders 0 new
(all 230 already held), **0 failed**.

Corpus is now **122,397 objects / 25.5 GB on disk, 0 missing, 0 mismatched, and
R2 still holds 0 authority objects** — the patch verified by the thing it was
meant to prevent.

*Not deleted:* `_staging` (3.1 GB on disk) and the original `/staging` inside
the old worker. Both are now redundant, but deleting them is a separate call.

Full detail: `docs/authority-corpus-archive.md`.

---

## 2026-08-05 — Europe is carried by a UK selection; the tickbox is gone

**Decided, final.** Selecting `uk` searches Strasbourg automatically and does NOT
search EUR-Lex. "Europe" is no longer a tickbox — it is shown in the picker as an
inert row reading "with UK", so the repositories behind it stay visible and
nobody has to guess whether a UK run reached Strasbourg. A plan that positively
names `eu` as a governing system opens EUR-Lex for that run.
**Built and passing 2026-08-05 — 278/278 invariants.**

**This entry was rewritten twice the same day; the reasoning is worth keeping.**
Draft 1 kept EUR-Lex behind its own tick. Ife removed the tick, which left
EUR-Lex unreachable, so draft 2 made the whole `eu` bucket ride with `uk`. That
was wrong in a way worth naming: `authorityWeight` scores an on-system source
1.15 and another system's law 0.4, so putting `eu` in the default engagement set
handed every EU document a ~3× promotion on UK questions with no EU dimension —
the promotion-of-noise failure that `authorityWeight`'s own comment was written
about. Ife then made the decisive point: **the UK left the Union but adopts the
Convention**, so the two halves of Europe should never have been treated alike.

The fact that settles it: **EU-derived legislation that still binds in the UK is
published as UK law on legislation.gov.uk**, which this engine already searches
under OGL. So EUR-Lex adds CJEU case law and little else to a UK matter — not
nothing, which is why naming `eu` still opens it, but not enough to earn a sweep
and governing weight on every UK question.

**Two traps this walked into. Do not re-introduce them.**

1. *`providerAppliesToSystems` fails open on an empty governing list.* An
   unplanned run therefore reached every provider, so a UK run with no alignment
   plan still pulled in EUR-Lex. Failing open is correct as a way of not
   filtering law away, and wrong as a way of ADDING another system's law. Fixed
   by `defaultGoverningSystems`, shared between the validator's
   named-nothing path and the engine's no-plan path so the two cannot drift.
2. *The narrowing must bite only on a bucket that CAME ALONG.* The first version
   keyed off `IMPLIED_ONLY_JURISDICTIONS`, which meant a scope of `["eu"]` — a
   question whose subject IS European law — also lost EUR-Lex. Four EU recall
   checks went red and caught it. The test is now whether the CARRIER (`uk`) is
   present, not whether the bucket is implied-capable.

**Why.** The ECHR is not foreign law to a UK lawyer — it is domesticated by the
Human Rights Act 1998. Any HRA or Convention-rights point needs Strasbourg
authority, so a UK-scoped run that silently omits it is under-retrieving on a
question of UK law. EU law is different: post-Brexit it bites only on assimilated
/ retained EU law, so auto-firing EUR-Lex on every UK question would spend a
sweep and add foreign-law noise to questions with no EU dimension.

The distinction already exists in the type system — `SYSTEMS_BY_JURISDICTION.eu`
is `["eu", "echr"]` (legal-system.ts) and `LegalSystem` keeps `echr` apart with
the comment "Council of Europe, not the EU. Kept apart because it is a different
order." This decision makes retrieval honour a split the types already record.

**Rejected.**
- *Adding `echr` to `SYSTEMS_BY_JURISDICTION.uk`.* Smallest diff, but it asserts
  that Strasbourg is a UK legal system. It is not. The tagging layer would then
  mislabel provenance, and provenance honesty is load-bearing here.
- *Leaving it as-is and telling users to tick both.* Rejected: it makes correct
  retrieval depend on the user already knowing the EU/Council-of-Europe
  distinction, which is exactly the knowledge the tool exists to supply.
- *Hiding the Europe row entirely.* Rejected: this codebase does not hide
  coverage. A user must be able to see that a UK run reaches Strasbourg.
- *Expanding the scope inside the engine.* Rejected: the engine's contract is
  "search exactly the jurisdictions you are handed", and the invariant that a
  UK-scoped retrieval returns only UK sources is worth keeping. Resolving user
  intent into scope is the API boundary's job, so `withImpliedJurisdictions` is
  applied in the run and align routes and in plan validation — not in `engine.ts`.

**One consequence worth remembering.** The alignment fallback — "naming no
governing system engages every system in the bucket" — now yields six systems for
a UK run, including `eu` and `echr`. That is load-bearing, not incidental: if it
stopped at the four UK systems, every HUDOC result would be tagged as a system
the plan does not engage, i.e. searched and then discarded as foreign.

---

## 2026-08-05 — HUDOC: request commercial reproduction permission from the ECHR

**Decided.** Send a written permission request to the European Court of Human
Rights (publications unit) to reproduce judgment text inside GE Tech. Sent
2026-08-05 to publishing@echr.coe.int.

**Why.** HUDOC is recorded `not_granted` in licensing.ts and the sweep is off.
The blocker turned out to be narrower than assumed: the ECHR copyright terms say
**nothing** about computational analysis, text mining or AI — unlike the Open
Justice Licence, there is no TDM carve-out. What puts GE Tech outside the free
grant is only that it is *commercial and access-restricted*, where the free grant
covers "private use or … information and education … free of charge". So this is
a commercial reproduction request, not a TDM licence request.

Prioritised above the E&W gap because Strasbourg coverage is a **UK** hole (see
entry above), the provider is already written and wired, and ECHR judgments are
in English — so no second-language retrieval stack is needed.

**Rejected.**
- *The ECHR web contact form* (`app.echr.coe.int/Contact/EchrContactForm`).
  Reachable, but it has no category matching a reproduction request, and it posts
  to an endpoint named `wsContactTest/api`. Kept as fallback.

---

## 2026-08-05 — BAILII will not be used, ever

**Decided.** BAILII is permanently off the table as a source. Do not revisit.

**Why.** Its terms prohibit precisely what this engine does, in almost these
words: "incorporating search results or HTML versions of judgments into another
website or **into the output of a computer program not provided by BAILII
itself**". It separately prohibits *storing* search results or HTML versions of
judgments, and prohibits bulk downloading by automated mechanisms. Its robots.txt
disallows the UK, Scotland, Northern Ireland, Ireland, Wales and EU paths for all
user-agents, and bans GPTBot site-wide. BAILII states it monitors for automated
access and blocks without notice.

It is therefore a *worse* position than Find Case Law, which excludes
computational analysis but publishes a free route to permission.

**Rejected.** *Using BAILII for depth of coverage pre-2003, where Find Case Law
thins out.* The coverage argument is real and irrelevant — the terms are refused
on their face, not balanced against benefit.

---

## 2026-08-05 — EU member-state law (France, Germany, Netherlands) is out of scope

**Decided.** No national law of any EU member state. Not now, not as part of the
current EU work.

**Why.** Two reasons, the second decisive. (1) `Jurisdiction` is
`us | ca | uk | eu` — there is no slot for a member state, so this is a data-model
change, not a provider file. (2) Retrieval is BM25 over a hand-authored **English**
concept map and English stopword lists. EUR-Lex sidesteps this by filtering to
`ENG`; national sources have no English edition. "Add France" therefore means a
stemmer, stopword list, concept map and verification layer in a second language.
That cost dwarfs every licensing question involved.

**Rejected.**
- *The European e-Justice ECLI search engine* as a one-integration shortcut.
  Verified 2026-08-05: the "resolver" redirects into a client-rendered search UI
  rather than returning a document, it surfaces metadata not full text, coverage
  is voluntary and uneven per member state, and the portal page was last updated
  17/11/2021.

**If revisited, France first.** Judilibre (Cour de cassation) via PISTE is free
under Licence Ouverte 2.0, and its bar on reusing judge identity data to evaluate
or predict professional practice is already satisfied by our no-judge-analytics
design. Its CGU (CGU_open_data_V8.pdf) has NOT been read.

---

## 2026-08-05 — Delaware completion + Texas discovery

**Decided: derive inventory from the publisher's own index, never from a threshold.**
The un-deployed `build-delaware-provenance-manifests.py` gated Register
completeness on `len(items) < 300`. The archive site yields 336 issue PDFs, so
that gate passed while capturing **zero** post-June-2025 issues. Replaced with
`/api/register/monthlyRegister`, which returns every issue from Vol 1 Issue 1
(July 1997). Result: 350 issues, volumes 1-30 contiguous, monthsSpanned == issue
count == 350. A count that equals an independently-derived expectation is
evidence; a count above an arbitrary floor is not.

**Decided: PDF-less routes are captured, not skipped.**
18 of Delaware's 1,161 active regulation routes have no `pdfId`. They return
official `htmlBody` (5.1 MB total; `title7/80` alone is 1 MB of DNREC rules —
only `title7/20` is a real "Reserved" stub). Stored as HTML artifacts under the
same source, so `us-de-admin-code` = 1,143 PDF + 18 HTML = full active-route
coverage.

**Decided: patch the proven ingester rather than swap in the new generic one.**
Finishing `us-de-admin-code` with `ingest-authority-manifest.mjs` would have
changed `adapter`, `history_note` and the metadata shape halfway through a
corpus. Added local-file + WAF-backoff support to `ingest-delaware-authority.mjs`
instead, so all 1,161 objects share one adapter and one metadata shape.

**Verified, contradicting the handoff:** Washington's `partial` crawl runs on
`us-wa-register` and `us-wa-session-laws` are superseded leftovers — later
`completed` runs cover the full planned inventory (1137 = 1128 + 9 unchanged;
197 = 13 + 184 unchanged). Storage parity passes on all 10 WA sources.

**Open WA gap:** `us-wa-rcw` holds exactly ONE object (`rcw/1.08.080`,
run_kind `fixture`, note says "citation-bounded"). Washington's *current* RCW is
not ingested; only `us-wa-rcw-archive` (102 annual editions) exists. Core scope
hole — do not call WA complete.

**Rejected for Texas statutes:** `data.capitol.texas.gov` (redistricting CKAN
only), `ftp.legis.state.tx.us` (times out), and every guessed same-origin path
(`/Docs`, `/zips`, `/sdocs`, `/assets/config.json` …) — statutes.capitol.texas.gov
is an Angular SPA that returns an identical 250,874-byte shell for ALL unknown
paths. `FileServerPath`/`TCASCore` are relative prefixes baked into the bundle
and still unresolved. Code inventory IS available at
`/assets/StatuteCodes.json` (30 codes + Constitution + Vernon's Civil Statutes).

## 2026-08-05 — Scope expanded to six categories, all 51 jurisdictions

**Owner decision.** Executive orders and attorney-general opinions are now in
scope for EVERY state, retroactively. Target is all 51 jurisdictions
(50 states + DC). Categories:

1. Constitution / statutory code
2. Administrative regulations
3. Statewide court rules
4. Session laws + registers (provenance/versioning)
5. Executive orders            *(added 2026-08-05)*
6. Attorney-general opinions   *(added 2026-08-05)*

Still excluded: judicial opinions / case law (CourtListener). Also out:
municipal ordinances, agency guidance/FAQs, secondary sources.

**Why, so the reasoning survives.** The product goal is preventing hallucinated
law. The inclusion test is therefore NOT "is it binding" but "would a lawyer
cite it, and does its absence leave the model ungrounded." AG opinions are
persuasive-not-binding, yet carry a rigidly citable format
(`Tex. Att'y Gen. Op. No. KP-0123`) that models confabulate fluently precisely
because the pattern is so learnable — holding the real corpus is what makes a
citation checkable. Executive orders are binding within the executive branch and
create/abolish agencies.

**No schema change needed.** `authority_sources.corpus_type` already permits
`executive-order` and `attorney-general-opinion` as distinct types, so retrieval
can weight them as persuasive rather than binding. That type separation IS the
safeguard — the risk of including them is mislabeling, not inclusion.

**The real hazard is inconsistency, not inclusion.** us-wa has 821 AG opinions +
539 EOs; us-de has zero. A user asking "any Delaware AG opinions on X" gets an
empty result and concludes none exist — hallucination-by-omission, which reads
as an answer rather than a gap. Per-state, per-category coverage must be recorded
explicitly so "not ingested" is distinguishable from "does not exist."

**Completeness bar unchanged:** an inventory count is only evidence when it
equals an independently derived expectation. For numbered series like EOs and AG
opinions that means a contiguous-sequence check, the same shape as
DE register = 350 = months elapsed Jul-1997..Aug-2026.
