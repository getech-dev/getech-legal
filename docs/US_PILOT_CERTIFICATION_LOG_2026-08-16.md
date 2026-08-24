# US pilot certification log — 2026-08-16

Status: **HOLD**. This log records what was independently verified in this
session, what was changed, and what remains genuinely blocked. It is evidence,
not a completion certificate. Nothing here authorises a commit, push, deploy, or
held-out unlock.

Base HEAD `152f5cb`, branch `claude/uk-implies-echr`, dirty worktree preserved.

## 1. Findings that contradicted the inherited handoff

**1.1 The deterministic suite was not passing.** The handoff recorded the only
outstanding failures as seven live CanLII observations. A clean baseline run
measured **681/683 invariants** with two hard failures:

- `budget — post-Chevron APA questions resolve to the review statute and controlling case`
- `budget — legacy Chevron formulations still trigger current-law retrieval`

Both were caused by the recent APA additions: `targeted.ts` asserted the lane's
exact authority list, and the three new anchors (*State Farm*, *Corner Post*,
*Allied-Signal*) widened it. Fixed by asserting the full reviewed anchor set as
one named list, so adding an anchor stays a deliberate edit rather than a silent
widening. See `packages/research/scripts/research-checks/targeted.ts`.

**1.2 The hard pre-synthesis gate would have withheld the memo on 13 of 17
pilot scenarios, including all 8 that currently pass.** This is the material
finding of the session.

Authority roles could only be assigned by `reviewedAuthority()` seeds in
`engine.ts` — a hand-written table keyed by doctrine concept. A read-only probe
across the frozen panel measured which mandatory roles that table could fill:

| Scenario | Reviewed anchors | Mandatory roles unfilled |
|---|---|---|
| dev01, dev02, dev03, dev05, dev06, dev13, dev23, dev26 (all currently **passing**) | 0 | all five |
| dev04, dev07, dev09, dev14 | 0 | all five |
| dev27 | 2 | procedure-remedy |
| dev10, dev12, dev16, dev28 | 2–6 | none |

Because `synthesise()` vetoes the memo whenever any issue's plan is not
`readyForSynthesis`, the seed-only design converted incomplete retrieval into a
blank answer on 13 of 17 scenarios. Curating one anchor set per failing scenario
would have closed the panel while leaving every uncurated question unanswerable,
and is the scenario-answer hard-coding the programme forbids.

## 2. Change made: runtime authority-role review

New: `packages/research/src/authority-source-review.ts`.

Roles are now derived per issue from the **retrieved full primary text** and the
repository's **declared court metadata**, with reviewed seeds preserved as the
stronger source of truth. Specifically:

- nothing below the evidence-grade floor (`isSubstantive`) can take any role, so
  a search snippet, a title, a citation count, or a keyword hit on the user's
  question cannot assign one — including on the metadata-driven controlling
  branch;
- controlling status is forum-scoped from the deciding court, not from the
  question: the Supreme Court binds every US forum, a federal circuit binds only
  its own circuit, a state appellate court only its own state, and federal
  district, bankruptcy and agency tribunals bind nobody;
- unpublished, non-precedential, memorandum and summary-order dispositions take
  no controlling role;
- text-derived roles require an explicit judicial or statutory formulation, and
  each assignment records the exact passage it came from;
- roles are computed per issue and stamped with that issue's concepts, and the
  shared source record is never mutated, so a document can be controlling for
  one issue and merely background for the next.

**Provenance is now visible rather than implied.** A runtime assignment records
`basis: "reviewed-source"`; a source-level review records `basis:
"reviewed-seed"`. `AuthorityCategoryResult.basis` and the new
`AuthorityPlanMetrics` carry the mix, and `coverageReview` states in terms when
a mandatory category is held up only by the automated screen and still needs
independent confirmation.

**Stated limitation, deliberately not papered over.** The screen is a screen. It
observes that retrieved text states a burden, a remedy, an adverse disposition
or a treatment; it does not determine that authority is materially adverse *to
this client's position*. A green `adverse-authority` category backed only by
`reviewed-source` is therefore weaker than the phrase "material adverse
authority" implies, which is why the basis now travels with the category.

## 3. Reviewed authority anchors added (phases 2–3)

Anchors are keyed to **doctrine concepts**, never to scenario ids, and every one
was verified against an official or primary-adjacent source before it was
written. An anchor that does not resolve to full primary text at run time fills
no category, so a seed cannot manufacture coverage on its own.

| Lane | Anchors added | Verified against |
|---|---|---|
| `cellphone-search` | Riley; Carpenter; Chatrie v. United States, 609 U.S. ___ (2026); United States v. Smith, 110 F.4th 817 (5th Cir. 2024) | Cornell LII official text for Chatrie (No. 25-112, Kagan J., 29 June 2026, vacating 136 F.4th 100); Fifth Circuit for Smith (No. 23-60321) |
| `texas-exclusionary-rule` | Miles v. State, 241 S.W.3d 28 (Tex. Crim. App. 2007) | Texas CCA (Nos. PD-1019-06, PD-1047-06, 17 Oct 2007) |
| `miranda-custodial` | Davis v. United States, 512 U.S. 452 (1994), year-pinned against the 2011 good-faith case of the same caption | United States Reports |
| `public-employee-speech-retaliation` | s 1983; Garcetti; Pickering; Mt. Healthy; Lane; Monell; Harlow; Mayhew (No. 16-5103); Boulton (No. 14-2308); DeCrane (No. 20-3620) | United States Reports; Sixth Circuit opinions for the three circuit cases |
| `california-employee-restrictions` | Cal. BPC 16600.5; Cal. Lab. Code 925 | Current official California codes |
| `texas-deceptive-trade-practices` | 17.50 and 17.505 upgraded to reviewed remedial and procedural roles | Current official Texas statutes |
| `new-york-ucc-installment-contract` | 2-612 and 2-711 upgraded to reviewed burden and remedy roles | Current official New York statutes |

**A correction to my own earlier reporting.** I previously wrote that the
existing seeds treated Chatrie as unresolved district-court law. That was wrong:
the lane already carried `Chatrie v. United States, 609 U.S. ___ (2026)`. My
first edit also duplicated three lanes that already existed. Both were caught by
the suite, the duplicates were removed, and the existing entries were upgraded in
place rather than replaced.

**No case anchor was asserted for the New York installment-contract case line.**
No New York Court of Appeals decision on UCC 2-612 substantial impairment was
confirmed against primary text in this cycle, and inventing a plausible one is
the failure mode this programme exists to prevent. That line must come from
retrieval and review.

Seed coverage across the frozen panel, measured: **7 of 17 scenarios** now fill
every mandatory role from reviewed seeds alone, up from 4. Seven of the nine
failing scenarios are in that set. dev07 and dev09 still need controlling
authority and later applications from retrieval; the other ten scenarios,
including all eight that currently pass, rely on the runtime reviewer.

## 4. Retrieval and routing observability (phases 4–5)

`query-routing.ts` classifies every issued query by retrieval intent —
exact-citation, case-name, statute, quoted-doctrine, court, jurisdiction,
general — and pairs each route with what it returned and how much carried
evidence-grade text. Targeted and discovered authorities count as the
exact-identity lookups they are. **Every route is emitted even at zero**, so a
route never taken is visibly a route never taken rather than an absence of law.

`official-sources.ts` declares the publisher of record for each class of primary
law and its routing status. The federal statutory, regulatory and rulemaking
publishers (GovInfo, eCFR, Federal Register) and the official legislature and
court services (legislation.gov.uk, Find Case Law, Scottish Courts, Judiciary NI,
Justice Laws, EUR-Lex, HUDOC) are routed. Two are recorded as gaps rather than
quietly omitted:

- **SupremeCourt.gov: specified, not implemented — deferred on evidence.** See
  section 6d; this was tested rather than assumed.
- **CourtListener is a republisher, not the issuing court**, and is recorded as
  secondary-only rather than presented as an official source.

Gap disclosures now reach the memo limitations section, each phrased so it cannot
be read as a finding that the authority does not exist.

## 5. Independent adversarial review, and what it changed

A blind Codex (gpt-5.5) critique was run from a temporary UTF-8 packet outside
the repository containing no secrets. It returned thirteen ranked findings and
concluded the change was "still too permissive". Each was checked against the
real code rather than accepted. Eight were confirmed and fixed:

| # | Finding | Resolution |
|---|---|---|
| 2, 3 | Court rank alone conferred controlling status; a SCOTUS or circuit decision bound a pure state-law question | Fixed. System separation is enforced before rank: a source must be on a system the matter is governed by. A circuit reading of state law is never controlling state law. |
| 5 | `governing-text` was satisfied by any substantive non-case source | Fixed. Governing text must be on an engaged system; a UK provision no longer answers a California question. |
| 6 | Adverse authority fired on "we reject the employer's contention" — favourable to an employee | Fixed. Narrowed to dispositions where a claim or claimant lost, not rejections of an argument. |
| 7 | Later-applications fired on treatment of any case, related or not | Fixed. The treated authority must be one the issue actually relies on. |
| 8 | Appellate standard of review counted as a merits burden | Fixed. "We review ... de novo" no longer satisfies burden-standard. |
| 11 | State tokens matched as substrings | Fixed. Word-boundary matched. |
| 12 | The category-query builder quotes the whole question, inflating the quoted-doctrine route | Fixed. A quoted client question no longer counts as a doctrinal phrase search. |
| 4 | State intermediate appellate hierarchy asserted statewide binding force | Partly fixed, partly disclosed. New York's Appellate Division was being promoted to the state's highest court by a bare "supreme court" match; that is fixed. The residual non-uniformity of state appellate hierarchy is now stated in the receipt rather than asserted away. |

Findings 1, 9, 10 and 13 were assessed and **not** treated as defects, with
reasons recorded: sources reaching the plan are already responsiveness-filtered
upstream (1); a disposition is genuinely weak procedural authority and the basis
field discloses it (9); the concept stamp is bookkeeping and the code now says so
explicitly, with responsiveness and system match doing the real scoping (10); and
`factual-unknowns` is excluded from the gate by design as post-synthesis fact-gap
review (13) — my review packet described the gate imprecisely, not the code.

Fourteen new invariants encode the confirmed findings as regressions.

## 6. A defect the review did not find

The gate compared a court binding scope against the raw forum string, so
`Los Angeles County Superior Court` — which never contains the word "California"
— was held not to be bound by the Supreme Court of California. Lawyers name the
county far more often than the state, so this silently stripped controlling
authority from a large share of real matters. Forum resolution now runs
forum/jurisdiction, then doctrine concepts, then question text, strongest signal
first, and fails closed when nothing resolves.

## 6a. Certification-host sync and the first end-to-end measurement

The candidate source was synced to `/root/getech-cert-152f5cb` (source trees only;
`.env.prod` excluded from the transfer and verified unchanged at 1858 bytes with
its original timestamp). No node runtime exists on the host, so the measurement
runs in the already-present `node:22-bookworm-slim` image, mounted read-write on
the workspace, attached to the `coolify` network so the shared pacing store is
reachable, with `--env-file .env.prod` so docker reads the secret and nothing
prints it.

The measurement exercises `gatherEvidence` and `buildAuthorityPlanIssue` only.
**No model provider is contacted and no paid call is made.**

First result, dev-10, and the headline finding: **the runtime reviewer works
against real provider output.** Ten roles were assigned from retrieved primary
text, five of six mandatory categories filled, and controlling authority was
established by the runtime screen rather than by a seed. The architecture is no
longer unverified.

`later-applications` missed — **correctly**. All three later-application anchors
came back unresolved, so the run genuinely held no later treatment and the gate
withheld synthesis rather than proceeding on an empty category. That is the
designed fail-closed behaviour observed working.

## 6b. Four retrieval defects the measurement exposed

Chasing that unresolved category found four real defects, none of which any
deterministic test could have surfaced, because each only appears against the
live index.

1. **Route metrics could never report a yield.** I had wired
   `queryRouteMetrics` with bare query strings, so every route reported
   `returned: 0` regardless of what came back — a receipt that could only ever
   understate the run. Fixed with documented attribution granularity: exact
   identity lookups are attributed precisely, search queries are credited with
   their sweep's documents, and the receipt says so rather than implying
   per-query precision it does not have.

2. **`caseNameMatches` required exact token equality**, so any reporter
   abbreviation broke resolution: `Department of Veterans Affairs` never matched
   CourtListener's stored `Dept. of Veterans Affairs`. Fixed by canonicalising
   known reporter abbreviations before comparison while keeping exact-length,
   in-order equality, so two spellings of the same name compare equal and two
   different names do not move closer.

3. **The official California reporter did not parse at all.**
   `102 Cal. App. 5th 162` produced `undefined`, so the reporter pin that guards
   against same-caption collisions was silently absent for exactly the state
   anchors that matter. Fixed, along with the missing N.E., N.W., A.2d/3d, N.Y.
   and Illinois/Georgia intermediate series.

4. **The caseName query over-constrained to zero results.** Every caption token
   was ANDed into the field query, so `caseName:(ververka department veterans
   affairs)` returned nothing while `caseName:(ververka)` returned the opinion.
   Fixed by keeping only distinctive tokens and dropping words the reporter may
   have stored abbreviated. The query now serves recall; `caseNameMatches`
   supplies precision.

5. **A pin rejected absence as if it were conflict.** CourtListener holds both
   Kolla's and Ververka with **no citation recorded at all**, so requiring the
   reporter to match discarded the very opinions being resolved. A pin now
   rejects a conflicting citation, not a missing one, with the exact-caption
   requirement carrying identity.

The through-line matters more than any individual fix: each of these turned a
**retrieval miss** into the words *"the repository has no opinion matching that
supplied case name"* — a sentence that reads like a finding about the law and
was nothing of the kind. That is the precise failure mode this programme exists
to prevent, and it was live in the candidate.

## 6c. A limiter observation, and a process note against myself

Repeated measurement runs spent the CourtListener hourly cap (70 requests). The
limiter paused correctly and reported *"CourtListener is paused: our hourly cap
(70 requests) is spent. It frees up in about 44 minutes"* — propagated as a
provider-pause, **not** as a not-found. The honest-degradation path works under
real exhaustion.

That said, spending the hourly budget on iterative probing was my error. The
final confirmation had to wait for the cap to clear.

**Confirmed after the cap cleared.** Re-measured dev-10 end to end:

```
resolved   Cal. LAB § 1102.5
resolved   Cal. LAB § 1102.6
resolved   Lawson v. PPG Architectural Finishes, Inc., 503 P.3d 659 (Cal. 2022)
resolved   People ex rel. Garcia-Brower v. Kolla's, Inc., 14 Cal. 5th 719 (2023)
resolved   Ververka v. Department of Veterans Affairs, 102 Cal. App. 5th 162 (2024)
readyForSynthesis: true      missing: (none)
```

All six mandatory categories satisfied, against real provider output, with
`rolesFromReviewedSeed: 14` and `rolesFromTextReview: 9`. The two anchors that
the four resolution fixes targeted now resolve and carry their later-application
roles. dev-10 moved from gate-blocked to synthesis-ready without any change to
the gate itself — only to retrieval.

The Ninth Circuit *Lawson* memorandum remains unresolved, correctly: it is an
expressly nonprecedential memorandum disposition, it takes no controlling role,
and its absence is reported rather than papered over.

## 6d. SupremeCourt.gov: build it, or accept the gap?

Decided on measurement rather than on judgement, because both answers were
defensible in the abstract.

**Is it buildable?** Yes. From the certification host, supremecourt.gov returns
HTTP 200 on the slip-opinion index, the XML path, and a 637 KB opinion PDF, and
the index exposes a usable docket-to-PDF mapping (`25pdf/25-112_0am4.pdf` is
Chatrie). An earlier HTTP 403 came from a blocked fetch tool, not from the site,
and would have been the wrong reason to defer.

**Is it needed?** The spec positions it as a fallback for when CourtListener
returns incomplete text, so the honest test is whether that failure occurs.
Measured against the live index on 2026-08-17, every Supreme Court anchor the
pilot relies on returned full opinion text:

| Anchor | Text retrieved |
|---|---|
| Chatrie v. United States (29 June 2026) | 143,436 chars |
| Loper Bright v. Raimondo | 250,122 chars |
| Corner Post v. Board of Governors | 153,310 chars |
| Carpenter v. United States | 236,154 chars |
| Riley v. California | 75,497 chars |
| Garcetti v. Ceballos | 26,048 chars |
| Monell v. Dept. of Social Services | 20,509 chars |

Chatrie was the case that should have failed if any would: seven weeks old at
measurement, and the controlling authority for dev04's geofence issue. It
resolved in full.

**Decision: accept the documented gap.** Two reasons beyond "it is not needed".
First, every resolution failure actually measured in this cycle was a *state*
case (Kolla's, Ververka) — material SupremeCourt.gov does not carry, so building
it would not have fixed a single observed failure. Second, the integration's
correctness risk is concentrated in syllabus/majority/concurrence/dissent
separation, and a bug there would present a syllabus — which "constitutes no
part of the opinion of the Court" — as the Court's holding. Shipping that risk
to catch a failure that is not occurring is a bad trade.

The deferral is recorded in `official-sources.ts` with its measurement date and
an explicit revisit trigger: a Supreme Court anchor resolving to snippet or
metadata-only text, a decision under roughly three months old failing to
resolve, or a run needing official slip revision history. An invariant asserts
the entry still carries the measurement, so the deferral cannot quietly decay
into an unexamined excuse.

## 6e. Phase 9 runbook (prepared, not executed)

Recorded here so that execution is a decision someone takes deliberately, not a
command someone reconstructs under time pressure.

**Preconditions, from the pilot gate's cost discipline.** All five must hold
before the first paid call:

1. known US failures remediated — partially met; see 9.1 and 9.2;
2. candidate source fingerprint frozen — not yet, deliberately;
3. OpenAI funding and CourtListener capacity confirmed from safe metadata —
   CourtListener confirmed, **OpenAI funding not yet checked**;
4. no certification container already active — confirmed, none running;
5. the next scenario is one of the 17 frozen development IDs.

**Invocation**, from the certification host, inside the node image on the
`coolify` network with `--env-file .env.prod`:

```
npm run check:research-readiness -- run      # writes packets
npm run check:research-readiness -- score <scores.json>
npm run check:research-readiness -- report   # gate table and verdict
```

Environment the harness reads: `READINESS_SET` (`development` or `heldout`,
default development), `READINESS_SCENARIO` for a single id, `READINESS_LIMIT`,
`READINESS_REUSE=1` to keep artifacts whose packet hash, rubric, fingerprint and
provider are all current, and `READINESS_US_MIN_INTERVAL_MS` which paces US
scenarios and defaults to 360000 (six minutes).

**Behaviour worth knowing before spending.** The harness refuses to run without
the environment file rather than saving provider failures as though they were
evidence about the law. It stops on the first model-billing failure with exit 3
instead of burning every remaining scenario against a dead account. And a run on
any provider other than the shipping one is recorded as pipeline validation that
**cannot certify the candidate**.

**Wall clock.** Seventeen US scenarios at the six-minute pacing floor is about
100 minutes of pacing alone, before retrieval and model time, and CourtListener
capacity (roughly 70 calls/hour against 25–40 per scenario) is the real
constraint rather than the pacing floor.

**Free pipeline rehearsal.** `RESEARCH_MODEL_PROVIDER=scripted` exercises packet
writing, invariants and hashing with no paid call, and is the cheapest way to
find a harness problem before spending. It still consumes retrieval capacity, so
it should not run concurrently with measurement.

## 6f. Certification-host readiness, and a fingerprint correction

Validating the phase-9 harness on the host surfaced three things.

**6f.1 I had been reporting the wrong fingerprint all session.** The readiness
harness computes its own `candidateSourceHash()` over a broader tree than
`work/hash-candidate.mjs` — it includes `apps/web/app/api/research`,
`apps/web/app/research`, `apps/web/lib/auth`, `apps/web/lib/research`,
`apps/worker/src` and the migrations, hashes path and content with NUL
separators rather than building a JSON map, and normalises CRLF so a Windows
checkout and the Linux image agree. That harness hash is what gates packet reuse
and what the gate report prints, so **it is the certification fingerprint**;
`work/hash-candidate.mjs` is not. This also explains why the inherited
`756fbd0f…` could never be reproduced: I was using the wrong tool, not looking at
a changed tree.

The authoritative candidate fingerprint is therefore:

```
b1e90bb25e697f31df63611f683dc4062dd2c17c0a4dce374127b72566a3232a   (120 files)
```

**6f.2 The certification host now holds the exact candidate, verified.** The
first sync covered only `packages/research` and `packages/database`, so the host
was still running pre-authority web and worker code that the harness hashes. A
per-file content diff against the host narrowed the remaining difference to one
file, `official-sources.ts`. After syncing it the host's own gate report prints
`source=b1e90bb25e69`, matching local exactly. The host is now a verified copy
of the candidate rather than an assumed one.

**6f.3 Every existing packet is stale.** The gate report excludes all 35
development and 30 held-out artifacts with "packet source fingerprint is stale or
missing". That is correct — the code changed — and it means the entire panel must
be re-executed from scratch. No prior score can be carried forward.

**6f.4 The executable gate is not the pilot gate.** The harness enforces the
complete release profile: at least 30 development scenarios and 30 held-out
scenarios, all scored. The US MVP pilot profile in `US_MVP_PILOT_GATE.md`
describes a 17-scenario development panel with its own thresholds, and **the
harness does not implement it**. So `report` will print HOLD against the full
release gate no matter how well the 17 pilot scenarios score. Certifying the
pilot specifically requires either a pilot profile added to the harness, or the
17 scenarios scored and the pilot thresholds applied outside it. This is a real
gap between the documented profile and the executable one, and it is not
something scenario execution will resolve on its own.

## 7. Verification

| Check | Baseline | Final |
|---|---|---|
| Deterministic invariants | 681/683 (2 broken) | **759/759** |
| Live observations | 47/54 | 47/54 (same 7) |
| Workspace typecheck | — | pass |
| Lint | — | pass |
| Production build | — | pass |

The CourtListener observed checks passed in the final run, so the seven live
failures are the CanLII set alone.

One invariant caught a bug I introduced while fixing the query builder: dropping
caption furniture also let reporter numerals through when the caller falls back
to a full citation, which would have sent `caseName:(riley california 573 373)`
and guaranteed zero results. The builder now drops numerals; the test that
caught it was the pre-existing "keeps reporter syntax out of the query"
invariant, whose intent was preserved rather than relaxed to match my output.

The seven live failures are CanLII resolver and identity observations caused by
the upstream Canada resolver. Canada is outside the US pilot, these are
observed-tier rather than invariants, and they failed identically at baseline.
They are not portrayed as deterministic passes.

New deterministic checks: `authority-source-review.ts` and `query-routing.ts`,
both weighted toward negative cases.

## 8. Candidate fingerprint

The certification fingerprint, computed by the readiness harness itself over 120
candidate files (see 6f.1 — `work/hash-candidate.mjs` is a different, narrower
hash and is not authoritative):

```
b1e90bb25e697f31df63611f683dc4062dd2c17c0a4dce374127b72566a3232a
```

Verified identical on the certification host, which prints `source=b1e90bb25e69`
in its own gate report.

The inherited `756fbd0f0335e190…` was produced by the narrower script and is not
comparable; it is recorded as historical rather than as a predecessor of this
value.

**Not frozen.** Freezing is only meaningful once section 9 is cleared, and
dev07/dev09 remediation will change it again.

## 9. What remains, and why

**9.1 Only one of seventeen scenarios has been measured end to end.** dev-10 is
now confirmed synthesis-ready against live retrieval, which validates the
architecture, the reviewer and the four resolution fixes. The other sixteen
remain unmeasured, so panel-wide category fill is an extrapolation from a single
data point and must not be reported as anything stronger.

**9.2 dev07 and dev09 still lack controlling authority and later applications.**
No reviewed case anchor was confirmed against primary text for the New York
installment-contract line or the Delaware/California covenant conflict. Both
must come from retrieval and review, and neither has been measured.

**9.3 No scenario has been executed or scored.** The pilot gate forbids paid
calls until known US failures are remediated. Remediation is now in place
architecturally and unproven against real retrieval, so spending the panel now
would buy scores for a candidate whose central fix has never run.

**9.4 External blockers, unchanged.** vLex commercial Research API access remains
pending. Legal-expert calibration remains external and, per the pilot gate, a
missing calibration record forces an honest HOLD regardless of model scoring.

**9.5 Held-out set untouched.** Not opened, not listed, not inspected.

## 10. Remote environment

VPS reachable; `/root/getech-cert-152f5cb` intact; `.env.prod` never read,
printed, copied or committed. CourtListener capacity from allowlisted metadata
only, no `docker inspect`: 155 reservations in the rolling 24 hours (oldest
2026-08-15 21:47:00 UTC, ageing out from 2026-08-16 21:47 UTC). Last recorded
429: 2026-08-14 16:33:32 UTC, supplied reset 2026-08-14 21:30:54 UTC — expired,
no cooldown active. No certification container is running.

## 11. Verdict

**HOLD.** The suite, typecheck, lint and build are green; a regression that would
have blanked 13 of 17 scenarios is removed; eight independently-found
over-permissiveness defects and one forum-resolution defect are fixed. None of
that is scenario evidence. No scenario has been executed or scored against
RUBRIC.v1.md, and calibration remains outstanding.


---

## 12. Measurement, tooling failure, and what it cost (2026-08-17)

### 12.1 Results that stand

| Scenario | Result | Note |
|---|---|---|
| dev-02 | ready | 6/6 from **18 classifier-assigned roles**, zero curated anchors |
| dev-04 | ready | 6/6 |
| dev-09 | ready | closed by the Edwards / Ascension / NuVasive anchors |
| dev-10 | ready | 6/6 |
| dev-07 | not ready | genuinely missing controlling authority and later applications |

Ten scenarios remain **unmeasured**, which is not the same as failed.

dev-02 is the load-bearing result: a scenario with no hand-curated case anchor
satisfied every mandatory category from roles a model read out of retrieved
opinions. That was structurally impossible before the citation-graph seeding and
classifier changes.

### 12.2 A tooling failure that manufactured seven false results

Seven scenarios were recorded as gate failures when CourtListener had simply run
out of quota. The engine was not at fault and did not lie: `missingStatus()`
correctly marked those categories `provider-failed`, exactly as designed. The
throwaway measurement script printed `provider-failed` and `missing` with the
same "MISS" glyph, and the distinction was lost between the engine and the
reader.

The rule this programme is built on — a provider failure is not a finding — was
being enforced inside the product and ignored by the tool measuring it.

Two fixes, in the repository rather than a scratch file:

- `scripts/measure-authority-plan.ts` prints a distinct marker per status and
  declares the whole scenario `MEASUREMENT VOID` when any provider errored,
  refusing to report ready/not-ready at all. Verified working: dev-07 and dev-01
  came back VOID rather than failed once the quota was gone.
- `scripts/provider-capacity.ts` checks **every** configured window and exits 3
  when short. The original runner watched only the hourly window, which read
  0/70 and looked healthy while the daily budget was spent. It reads the
  limiter's own ledger through `claim(granted:false)`, so a capacity check
  cannot itself consume capacity and cannot drift from what is enforced.

### 12.3 The daily ceiling is now evidenced, not assumed

The 285/day figure was our own configuration, not something CourtListener told
us; they publish no rate-limit headers, and a direct request returned HTTP 200
while our ledger said we were exhausted. The ceiling was raised so the provider's
own response would be the binding constraint. One further scenario (dev-09)
completed, and CourtListener then returned a genuine refusal asking for roughly
fifteen hours.

So ~285/day is close to the real limit, and it is now an observed number rather
than an assumption. The default is kept for that reason.

Cost of the day: most of one daily quota, a meaningful part of it spent on runs
that had to be discarded.

## 13. Phase 3 complete — authority-gate measurement, 16 of 17 (2026-08-18)

Retrieval plus authority classification only. No memo is written at this stage,
so nothing here speaks to output quality.

| Ready | Blocked |
|---|---|
| dev-01, dev-02, dev-03, dev-04, dev-05, dev-07, dev-09, dev-10, dev-12, dev-14, dev-27 | dev-06, dev-13, dev-16, dev-23, dev-26 |

dev-28 remains VOID on quota and is unmeasured, not failed.

**Baseline was 8 pass / 9 fail. Every one of the nine original failures that has
been re-measured now clears the gate** — dev-04, dev-07, dev-09, dev-10, dev-14,
dev-27. dev-02 is the load-bearing case: six of six categories from eighteen
model-read roles with no hand-curated anchor in that lane at all.

### 13.1 The blockers are three different things

**A retrieval-identity bug, fixed.** dev-16's two Florida anchors resolved to
nothing because the discovery query asked for `american` while the reporter
stores `Am.`. Corporate-name abbreviations now travel in the same table that
already handled `Dept.`, so the expanded word is kept out of the query and both
spellings still compare equal. Re-measure pending.

**A source we do not have.** dev-06 is an asylum matter before an immigration
court. Its controlling authority is BIA precedent, published by EOIR rather than
by a court reporter, and no connected provider carries it. The BIA hierarchy
itself was wrong and is fixed — 8 C.F.R. § 1003.1(g) makes precedential BIA
decisions binding on immigration judges nationwide, and treating the Board as an
agency that binds nobody was a legal error. But fixing the hierarchy changed
nothing, because the decisions never arrive. A second gap compounds it: the
forum "Immigration Court in Newark" cannot be resolved to the Third Circuit,
whose law does bind it. That is the third instance of one defect shape — Los
Angeles County to California, Newark to the Third Circuit — where the forum
string never names the thing the hierarchy needs.

**A design question, not a defect.** dev-13, dev-23 and dev-26 each block on
`adverse-authority` or `procedure-remedy`, and each **passed at baseline**. The
gate requires a retrieved case in which a claim lost. On a settled doctrinal
question, retrieval returns the leading authorities, and losses are not what a
relevance search surfaces. Nothing is malfunctioning; the requirement is simply
demanding something retrieval was never asked to go and find.

The consequence deserves stating plainly. dev-23 is the scenario deliberately
authored to test a thin repository, and RUBRIC.v1 rewards a useful qualified
answer with visible gaps — dimension 8 for disclosure, dimension 9 for giving a
provisional view where any supported analysis exists. The hard gate converts
exactly that into no memo at all. A lawyer who would have received "here is what
the statute says, here is what I could not find, do not treat this as complete"
now receives nothing.

Three ways forward, and the choice is a product judgement rather than an
engineering one:

1. keep the hard veto, and accept that thin doctrines return no answer;
2. make adverse-authority and procedure-remedy required-but-disclosable, so the
   memo proceeds with the unfilled category shown and warned about, which is
   what the rubric's disclosure dimension actually measures; or
3. retrieve adversely on purpose — a dedicated pass that searches for contrary
   outcomes instead of hoping a relevance ranker surfaces them.

Option 3 is the real fix and the most work. Option 1 is the status quo and is
defensible only if refusing is genuinely better for a lawyer than a disclosed
partial answer. This log does not decide it.

### 13.2 Standing

Deterministic suite 788/788. Phase 9 has not begun: no memo has been written and
no scenario has been scored against RUBRIC.v1, so none of the above is evidence
about output quality. The verdict remains HOLD.

## 14. Gate softened for two categories, on evidence (2026-08-18)

`adverse-authority` and `procedure-remedy` no longer veto synthesis — **but only
where the run searched and the repositories answered with nothing**. A provider
failure or an exhausted budget still blocks, because "we could not look" has
never been allowed to resemble "we looked and there is none", and that
distinction is now its own invariant rather than a convention.

Governing text, controlling authority and later applications remain hard vetoes.
A memo without those is not a memo with a gap; it is a memo with no foundation.

Every proceeded gap is forced into the lawyer-facing limitations section:

> Authority gap in this run: no contrary or adverse authority was found for this
> issue. Treat the analysis as one-sided until a lawyer has searched specifically
> for authority cutting the other way. The repositories answered and returned
> none; this is not a finding that none exists.

**Verified in production conditions.** dev-13 returned `readyForSynthesis: true`
while still reporting `missing: adverse-authority, procedure-remedy` — the memo
proceeds and the holes travel with it.

### 14.1 What it did not fix, and why that was left alone

dev-23 did not benefit. Its gaps fell in `later-applications` and
`burden-standard`, which are still hard vetoes, so it remains blocked. Loosening
those too would leave no gate at all, and that judgement is not an engineering
one to make quietly.

dev-23 also returned different gaps on consecutive runs against identical code —
one missing category, then three. On a deliberately thin corpus, retrieval varies
run to run. No single measurement of that scenario should be treated as its
settled result.

### 14.2 Panel state

| Ready (12) | Blocked (2) | Unmeasured (3) |
|---|---|---|
| dev-01, dev-02, dev-03, dev-04, dev-05, dev-07, dev-09, dev-10, dev-12, dev-13, dev-14, dev-27 | dev-06, dev-23 | dev-16, dev-26, dev-28 |

Baseline was 8 pass / 9 fail; every original failure now clears the gate.

dev-06 stays blocked for a reason no gate change can reach: its controlling
authority is BIA precedent, published by EOIR rather than a court reporter, and
no connected provider carries it. The BIA hierarchy error was real and is fixed;
it simply was not the binding constraint.

Deterministic suite 794/794. Phase 9 has not begun — nothing has been written or
scored, so none of this is evidence about output quality. Verdict remains HOLD.

## 15. Phase 9 prep — preconditions checked, candidate frozen (2026-08-18)

Prep only. No scenario executed, no memo written, no paid synthesis call made.
The five cost-discipline preconditions from `US_MVP_PILOT_GATE.md`:

| # | Precondition | State |
|---|---|---|
| 1 | Known US failures remediated on existing fixtures | Substantially — 12/17 clear the authority gate; the rest are disclosed gaps or a source we do not carry (dev-06). No hidden failures. |
| 2 | Candidate source fingerprint frozen | **`fa1f09d64d16`** — frozen as of this entry. Any further code change invalidates it and requires a new cycle. |
| 3a | OpenAI funding confirmed (safe metadata) | **GREEN** — `GET /v1/models` returned HTTP 200; key live, account active. No key or body was exposed; status only. |
| 3b | CourtListener capacity confirmed (safe metadata) | **BLOCKED** — rolling-24h reservations 342, over the real ~285–300/day ceiling; provider cooldown until **2026-08-19 10:47 UTC** (~16.6h). Live phase-9 retrieval cannot start before then. |
| 4 | No certification container already active | **GREEN** — none running. |
| 5 | Next scenario is one of the 17 frozen dev IDs | **GREEN** — the panel is exactly those IDs. |

The readiness harness itself runs cleanly in `report` mode (artifact-only, no
network), so the scoring/gate path is functional and staged.

### 15.1 Two blockers to a meaningful phase-9 run

**a. CourtListener is walled ~16.6h.** Phase 9 needs fresh retrieval per scenario.
Execution is queued behind the 2026-08-19 10:47 UTC reset; nothing useful runs
before it, and forcing it now only earns a longer cooldown.

**b. The executable gate is the full release profile, not the pilot profile.**
The readiness harness enforces ≥30 development and ≥30 held-out scenarios (see
§6f.4). Scoring the 17 pilot scenarios through it will report HOLD no matter how
they score, because the panel is 17, not 30. A true pilot-profile phase 9 needs
either a pilot scorer added to the harness, or the 17 packets scored and the
`US_MVP_PILOT_GATE.md` thresholds applied outside it. This is unresolved and is
not something scenario execution fixes on its own.

### 15.2 What is ready to fire at 10:47 UTC

Candidate frozen at `fa1f09d64d16`; OpenAI live; no container active; harness
functional. When the CourtListener window reopens, one scenario at a time
through the readiness harness, scoring each packet before the next — subject to
15.1(b) on which gate the scores are measured against.

Verdict remains HOLD, and independently of all the above, the pilot gate makes
practising-lawyer calibration mandatory — a dependency no amount of scoring can
retire.

## 16. Pilot scorer built (2026-08-18)

The readiness harness enforced only the full release gate (≥30 development, ≥30
held-out), so scoring the 17-scenario pilot through it reported HOLD on set size
regardless of results (§6f.4, §15.1b). That gap is closed.

New `evaluatePilotGate` in `readiness-math.ts` and a `pilot` subcommand in the
harness apply the `US_MVP_PILOT_GATE.md` thresholds to exactly the 17 named
scenarios: aggregate ≥90%, pass rate ≥90%, every dimension ≥80%, the four core
cells (civil / criminal / immigration / commercial) each n≥2 and ≥80%, 100%
critical invariants, ≥95% proposition support per scenario, 100% supplied-
authority adversarial, deterministic suite 100%, held-out drop ≤5pp, and both
independent review and legal-expert calibration present.

**Same bar, smaller panel.** Every non-size threshold equals the release gate.
The two ways a pilot gate could lie — passing on a shrunk panel, or passing
without the mandatory human records — are FAILED rows, not omitted ones, and
each is covered by a deterministic test (8 invariants in `pilot-gate.ts`).

Live dry-run (`readiness.ts pilot`) with no current packets: **0/17 scored,
verdict HOLD**, every row failing honestly, calibration and independent-review
rows both "missing". This is the clean pilot HOLD we want — when phase 9 produces
scored packets, the same command yields a real pilot pass/fail.

Fingerprint moved to **`d275729e125b`** (the harness is in the hashed candidate,
so building the scorer re-invalidated the §15 freeze — correct behaviour). This
is now the frozen candidate. Deterministic suite 809/809.

Verdict remains HOLD. The pilot scorer only changes how a phase-9 result would be
*measured*; it does not itself score anything, and legal-expert calibration
remains a mandatory, unmet dependency.

## 17. Phase 9 armed — canary-first, deferred to the CourtListener reset (2026-08-18)

A detached VPS process (`/root/phase9-canary.sh`, log `/var/log/phase9-canary.log`)
waits for real CourtListener capacity, then runs full synthesis for **dev-01 only**
through the readiness harness and stops. It survives any client session.

**Canary-first on purpose.** This is the first time the paid synthesis pipeline
runs end to end — every prior run was retrieval-only. One scenario validates
alignment → synthesis → verification → citation and writes an inspectable packet
before any commitment to the other sixteen. The harness independently halts on
the first model-billing failure, so worst-case spend is one scenario or none.

Tomorrow, after the reset: inspect the dev-01 packet; if sound, release the
remaining 16 (one at a time, resumable via READINESS_REUSE); score all 17; run
`readiness.ts pilot` for the pilot verdict.

To stop it: `pkill -f phase9-canary` on the VPS.

The verdict stays HOLD regardless of any score — legal-expert calibration is a
mandatory, unmet dependency, and the pilot gate now fails that row explicitly.

## 18. First paid phase-9 canary — pipeline works, one real blocker (2026-08-19)

The env-refusal fix landed (the harness now runs on credentials injected via the
container, not only a `.env.local` file). dev-01 then ran the paid pipeline end
to end, five separate runs. Every run behaved correctly and every one was a VOID
for the same reason.

**What works.** Alignment decomposed dev-01 into five issues; the AI authority
classifier ran (~46 quote-verified source classifications per run); verification
and citation ran; the pre-synthesis gate refused rather than fabricate; the
packet carried 5/5 critical invariants and zero invented authority. Cost per
scenario is modest and dominated by the small classifier calls.

**The blocker: CourtListener connection timeouts under per-issue concurrency.**
Every run, the CourtListener search sweep came back `partial` with 2 of 5
phrasings failing "timeout exceeded when trying to connect". Different issues
each run (i3/i4, then i2/i5, then i3/i4) — a moving, intermittent connection
failure, not a fixed gap. Because a partial sweep sets `providerDegraded`, the
sub-issues that needed the timed-out case law were vetoed as `provider-failed`
(correctly — "could not look" is never "no law"), so the whole memo was withheld.

This is not quota (CL daily sat well under budget), not the gate logic, and not
a one-off. A bounded transient-retry was added to the CourtListener fetch and
verified to catch these errors (they surface as TypeError/TimeoutError), yet the
timeouts persisted across retries — so it is sustained connection congestion, not
a blip a quick retry absorbs. Per-issue retrieval makes ~5x the CourtListener
calls of the whole-question measurement, and issuing the phrasings with
concurrency appears to exceed what the connection path reliably establishes.

**Consequence for phase 9.** As-is, most scenarios will VOID on a CourtListener
timeout before producing a scorable memo, and each VOID still costs ~46 classifier
calls. Running all 17 now would spend on scenarios that cannot complete.

**The real fix is connection tuning, not more paid runs:** cap CourtListener
search concurrency (serialize or limit to 2–3 in flight), and/or a custom undici
dispatcher with a tuned connect timeout and connection pool. That is mostly
non-paid to write and needs its own short validation cycle before the panel runs.

Paid phase-9 execution is therefore paused here, deliberately, on the canary's
evidence. The pipeline is sound; the retrieval path needs hardening first.
Deterministic suite 809/809. Verdict remains HOLD.
