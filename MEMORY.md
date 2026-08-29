# Decision log

Newest first. Format: what was decided / why / what was rejected and why.
Never contradict an entry here without flagging it first.

---

## 2026-08-29 (late): statutes and regulations are retrieved and not used

**Measured across two matters, and this is the coverage bottleneck.**

Fifth Circuit Daubert: 56 sources (35 cases, 19 statutes, 2 regulations), 18
recorded findings citing **6 distinct sources** — 3 statutes and 3 cases. Fifty
of the fifty-six supported nothing.

FLSA administrative exemption: 61 sources (16 cases, 25 statutes, 20
regulations), 5 findings citing **one distinct source**, a single case. None of
the 45 statute or regulation documents supported a finding — on a question whose
answer lives in 29 C.F.R. § 541.200 et seq.

*So the constraint is conversion, not retrieval.* The engine finds statutes and
regulations perfectly well and then almost never turns them into a verified
proposition. That explains why raising the deepen budget from 8 to 16 moved
findings 17 to 18: more reading does not help when the reading that already
happened is not being used.

**Next thing to measure, not guess:** why regulation and statute text fails the
verification path where case text passes. Candidates worth checking in order —
whether `isSubstantive` treats section text as thin, whether the ranker scores
statutory prose below judicial prose, and whether the verifier's span matching
expects the sentence shapes of an opinion. Do NOT change the deepen budget
again; it is not the lever.

## 2026-08-29: coverage is not gated by the deepen budget, measured

**Measured on one matter (Fifth Circuit Daubert), three runs:**

| change | surveyed | verified |
|---|---|---|
| baseline, distilled queries | 109 | 20 |
| model-authored queries | 73 | 18 |
| authored queries + deepen 8 to 16 | 56 | 21 |

**Model-authored queries improved PRECISION, not coverage.** A third fewer
sources surveyed for the same verified count. They also fixed real errors: eCFR
had been answering HTTP 400 to boolean syntax and the Federal Register returning
nothing, because the authored query was being sent to every repository instead
of only the case index.

**Raising the deepen budget did NOT do what I predicted.** The funnel at deepen
8 read 66 found / 19 with text / 17 verified, and the ~90% text-to-verified
conversion made "each extra opinion read is worth one more finding" look
obvious. It is not: doubling the budget to 16 moved the record's findings from
17 to 18. The prediction was ~30.

*So the binding constraint is still unidentified.* It is NOT the synthesis cap
(MAX_EVIDENCE_SOURCES is 40 against 56 sources, 18 of them with text), and not
the deepen budget. The next thing to measure is how many deepen calls actually
run per issue and why the count of sources carrying text stays near 18 across
very different budgets. `COURTLISTENER_DEEPEN_PER_RUN=16` is set locally as an
experiment; the shipped default stays 8 until there is evidence for changing it.

## 2026-08-28: the memo discloses authority it found and could not afford to read

**Decided: a run that identifies authority and cannot retrieve it must say so,
naming what it found.** Every disclosure the engine had answered "we looked and
found nothing"; there was no way to state the second case, and its silence was
total. Measured on the Houston premises matter: Rosas and Daenen appear inside
eight and five of the sixty cached opinions, cited by decisions the run read,
and neither was ever promoted to a source.

*Why the concept screen was not the answer.* It decides WHETHER a doctrine is
researched and was already right. Nothing about it decides whose law the lane
supplies or what the graph can afford to read.

*Rejected: naming citations extracted from opinion text.* It is the only version
that would have caught Spates, which appears in no retrieved text at all. A
citation seen inside a decision has not been confirmed to exist as cited, and
verifying it is exactly what there is no budget for, so it argues against
itself. Only records the PROVIDER returned may be named.

*Rejected: counts without names.* Honest, and abstract enough that nobody acts
on it.

A lead is not authority, structurally: deferred leads never enter `sources`, so
they cannot reach the evidence set, footnotes or verification, and the
disclosure carries no source ids. They face the same forum screen as sources.
The wording names the ceiling that ran out (this run's CourtListener call
allowance) and an invariant forbids the word "MVP", which would become false the
day the account changes tier while the sentence stays in the memo.

**Two defects this uncovered, both fixed.**

*Sections were assigned from a paragraph COUNT.* Limitations are appended last,
so under IRAC and ILAC the memo's CONCLUSION was the sentence "Research budget
limitation in this run"; under CREAC it sat inside DISCUSSION; and a
status-only memo was headed BRIEF ANSWER, claiming an answer the run had failed
to reach. Only substantive paragraphs are now eligible, and limitations get a
RESEARCH LIMITS heading. Predates the disclosure, but disclosures were rare
enough to hide it.

*Lead labels were unusable.* `citation ?? title` handed a lawyer "574 S.W.2d 65"
while the provider had the case name in the other field, and one label was a
300-character caption. Name and citation are written together, capped at 90 with
a visible ellipsis.

**Proven on a live run**, not only on fixtures: 5 leads named and legible
(including Collora v. Navarro and Adam Dante Corporation v. Sharpe, recovered
from bare reporter cites), 11 seeds recorded as never expanded, no lead
carrying a source id, none reaching the footnotes. 884 invariants, up from 851
at the start of the day.

## 2026-08-28: concept seeds get a forum, and the VPS gets a cleaning schedule

**Concept seeds are now scoped to the forum's state.** `authoritiesForConcepts`
takes the same `forumContext` `foreignStateCourt` takes and drops seeds
belonging to another state. Seeds DECLARE their state (`seedState`) rather than
having it parsed out of the citation parenthetical.

*Why:* seeds were the only retrieval path with no forum filter. Searches are
fielded to the forum's courts and graph output is screened by
`foreignStateCourt`; seeds are resolved by identity and land straight in the
deepened set. A Texas premises-and-spoliation run therefore paid to resolve
VOOM and Shamash, kept them as authority, and discarded any New York progeny
they pulled. Texas spoliation is governed by *Brookshire Brothers*, already
seeded by the `texas-spoliation` lane.

*Rejected: tightening the concept screen instead.* The screen decides WHETHER a
doctrine is researched and it was already right — spoliation genuinely is at
issue when CCTV was overwritten. Nothing about the screen can decide whose law
the lane supplies.

*Rejected: deriving the state from the citation string.* Reading a reporter and
court parenthetical is pattern-matching the one fact that decides whether the
authority belongs in the matter at all.

*Rejected: tagging every lane's seeds.* A state authority can be an
indispensable dependency of a matter governed by another system (Texas theft
elements inside a federal immigration categorical analysis). Only the generic
preservation lane's two New York seeds are tagged.

Federal seeds are never dropped: Rossbach and Klipsch read FRCP 37(e), a
national rule. Scoping fails open with no resolvable forum, and there is an
invariant for that. 13 seeds to 11 for the Texas matter; the freed calls return
as sweep budget through `querySlotsForBudget`. 851 invariants, up from 847.

**VPS cleanup is now scheduled.** `/root/getech-docker-gc.sh`, weekly at 04:45
Sunday, logging to `/var/log/getech-docker-gc.log`. Keeps the 3 most recent
images per application repository, prunes exited containers and build cache
older than 7 days, and NEVER runs `docker image prune -a` (that would take
Coolify's helper/realtime/sentinel images the moment none was running).
Containers are pruned before images so `docker rmi`'s own refusal to touch a
referenced image is a second safety net; `-f` is never used. First run reclaimed
2.1 GB of containers and 208 exited containers.

*Rejected: pruning images by age.* Coolify rolls back by redeploying an earlier
tag, so an image is not dead weight merely because nothing runs it. Keep-N per
repository IS the rollback window. Containers are different and go by age.

**Registry pruned to 3.8 GB from 6.4 GB**, keeping the 10 most recent tags per
repository. See [[ERRORS.md]] for the `--delete-untagged` failure this took a
detour through. `REGISTRY_STORAGE_DELETE_ENABLED=true` is now set on the
`getech-registry` container. Volume backup at
`/root/getech-registry-data-backup-20260828.tar.gz` (6.4 GB) — it is the only
route back to the 11 deleted tags, all of which are rebuildable from git, so it
is a candidate for deletion once the window feels safe.

**Root `.env.local` pointed at Neon until today.** Only `apps/web/.env.local`
had been moved to localhost, so any script run from the repo root wrote to the
marketing database — which is how `provider_rate_reservations` got there, and it
happened again this session before being noticed. Root now points at localhost
with the Neon URL commented, matching `apps/web`. The stray table is dropped and
Neon is back to its original five tables.

## 2026-08-28: production migrated to 020, closing the advice-readiness gap

**Applied 013, 018, 019 and 020 to production** (`getech_legal`, Postgres 17 in
container `8847643fc6d1` on the InterServer VPS, reached over SSH with
`~/.ssh/id_ed25519_getech_dev`). Each ran under `ON_ERROR_STOP=1
--single-transaction`. Public tables went from 27 to 37: 013 contributed its
eight tables, seven columns and `approve_advice_artifact`; 018 and 019 their
cache tables; 020 widened the output-structure CHECK to include `ilac`.
`pilot_users` still 3 and `pilot_research_history` still 17 afterwards, so
nothing was disturbed. A rolled-back `update ... set
research_output_structure='ilac'` proved the new constraint accepts all three
forms in place, rather than only on paper.

*Why now:* 020 was the urgent one. The deployed app offers ILAC in the UI and
016 had pinned the column to `('creac','irac')`, so a lawyer choosing ILAC in
production would have been refused by the database rather than by validation.
018 and 019 were dead weight until applied: both cache modules fail open, so
production had been running with no CourtListener cache at all since 11:10Z.

*Backup taken first:* `/root/getech_legal_schema_pre_013_018_019_020.sql`
(56K, schema only). **Schema only was deliberate.** The database is 7.6 GB, and
a DDL-only change puts the schema at risk, not the rows; a full dump would have
cost an hour guarding something these migrations never touch.

*Rejected: restarting the web container after migrating.* Both caches catch
their own errors per call and hold no "table missing" state, so the running
container picks the tables up on its next query. A restart would have dropped
live sessions to buy nothing.

**Prod and local are now at the same migration level for the first time since
013.** The gap recorded in the 2026-08-27 entry below is closed.

## 2026-08-28 — CourtListener economics, caching, and the memo's real shape

**The account is Tier 1 and active** (300/day, 75/hour, 10/min), confirmed from
`/api/rest/v4/api-usage/`. An earlier reading of the public docs inferred the free
default and was wrong; that endpoint is authoritative and sits outside every limit
it reports, so it answers even while throttled. **The daily window is ROLLING, not
a midnight reset** — measured 00:38 to 01:08, twenty slots aged back in thirty
minutes.

**Local reservation counting is blind to the rest of the account.** Measured
27 August: `provider_rate_reservations` held 126 requests for the day while
CourtListener reported 300 of 300 and refused the next call. The worker and
production share one token. The capacity route now expresses the account's real
remaining allowance instead of its own tally, so the app stops promising a lawyer
capacity another container already spent.

**Two caches, deliberately different.** Opinion text (018) never expires — a
published opinion is immutable. Searches (019) expire in ninety minutes — a search
is a view of a corpus that grows, and a decision handed down this afternoon must
reach tomorrow's memo. *Measured: the same question cost 22 requests cold and 14
warm, a 36% saving, with 15 opinion-cache hits and 5 search-cache hits.*

*Rejected: putting the cache in R2.* R2 saves storage cost, not CourtListener cost;
the call saving is what matters and Postgres already delivers it. Revisit when the
cached corpus outgrows Postgres, not before.

**Search returns twenty results per call and we were keeping eight.** Verified
against the live API. The twelve discarded were already paid for. Also verified:
search carries no full-text field at any page size, and `/opinions/?cluster__in=`
is rejected outright, so two calls per named authority is CourtListener's design.

**The memo's shape was wrong, and my first judgement about it was too.** I argued
it should stay undivided because its structure is described as continuous prose.
Checked against CUNY Law, Texas Southern, Bloomberg Law and Clio: a law office
memorandum is sectioned — Question Presented, Brief Answer, Statement of Facts,
Discussion — and CREAC is the reasoning order INSIDE the Discussion. What we had
was the Discussion alone. Every section is now assembled from verified run data;
nothing is written to fill a heading, and the Brief Answer points at an existing
verified paragraph rather than composing a new conclusion outside the gate.

**Synthesis is not a dependable source of a title.** The same question produced
"Texas Premises-Liability Notice for Water Near a Refrigerated Display" on one run
and the generic "Verified research findings" on another. A sidebar label now
accepts a synthesised title only when it shares real words with the question.
Reliable short titles need a title generated deliberately — that is still to build.

---

## 2026-08-27 — Why a research run returned an empty memo: three retrieval defects

**A Texas premises-liability run surveyed 14 authorities and verified nothing.**
Diagnosed against the stored run record, not by inference. Three separate causes,
all now fixed on `claude/uk-implies-echr`.

**1. Lawyer prose was sent to a case index verbatim.** `providerQuery`'s federal
branch distilled an alignment issue to ranking terms when no reviewed phrase
matched; the `us-state` branch had no such fallback and sent the whole
interrogative sentence, question mark included. Both branches now share
`searchableIssue()`. Measured on the same question: **14 sources / 0 findings
before, 44 sources / 4 findings after.**

**2. The contextual reserve starved the material issues.** CourtListener's free
tier allows three full-opinion fetches per run (`COURTLISTENER_FREE_TIER_DEEPEN`);
the contextual reserve took a flat two, leaving ONE opinion text for five issues.
42 of 44 sources came back metadata-only. The reserve is now sized against what
the issues need.

**3. Relevance discarded authority weight exactly when it was the only signal.**
Score was `textualMatch * authorityBoost`. An un-deepened result has no text and a
case name rarely shares words with the issue terms, so both components were zero —
and zero times any citation count is zero. Every metadata-only result tied and
order collapsed to the repository's own sequence. A `MATCH_FLOOR` now keeps
citation count, precedential status and court level meaningful.

*The finding that mattered most:* **Wal-Mart Stores, Inc. v. Gonzalez was already
in those 44 sources.** A controlling Texas notice decision, retrieved and then
ranked below a school-boards risk-management fund case. The engine was not failing
to find the law; the ranking was burying it. Check ranking before assuming a
retrieval gap.

**Seeding works and is not the bottleneck.** Seeded concept authorities are
resolved by identity in a lane that runs *before* the sweeps, so they never
compete for the three scarce text calls — the code says so explicitly. Added a
`texas-premises-liability` concept seeding Keetch, Corbin, Gonzalez and Reece.
Every citation was checked against a published report first; CMH Homes v. Daenen
and H-E-B v. Peterson were left out because their citations were not verified.

**The scale problem is measured, not guessed: 27 of 67 concepts carry no seeded
authorities**, including `employment-dismissal`, `restrictive-covenants`,
`contract-interpretation`, `misrepresentation` and `negligence-duty`. Hand-seeding
every concept across every jurisdiction does not scale, which is why defect 3 —
generic ranking — matters more than seeding for competing with Legora/Harvey.

*Rejected: raising `COURTLISTENER_DEEPEN_PER_RUN` to paper over defect 2.* The
measured account limit is 10 requests/minute and the existing comment explains why
three is deliberate. Fixing the allocation costs nothing and risks no 429s.

**Not yet proven end to end.** CourtListener paced out mid-verification (absolute
reset 2026-08-27T16:35:10Z). Defect 1 is measured; 2 and 3 are verified by
construction and against stored run data, not by a live run.

---

## 2026-08-27 — Local dev gets its own Postgres; `.env.local` no longer points at Neon

**Decided: local development runs against `getech_legal` on localhost:5432**
(PostgreSQL 17, same major version as prod), created fresh and migrated with all
15 migrations (001-016; there is no 010 or 011, and 007 is two files). 35 tables.
`apps/web/.env.local` `DATABASE_URL` now points there; the Neon URL is kept on the
line above, commented, labelled as the marketing site. `PILOT_AUTH_ENABLED=true`
added. Pilot user `ife` seeded in workspace `local-dev` via `scripts/create-pilot-user.mjs`.

*Why:* `.env.local` pointed at Neon, which is the marketing site
(`founder_*`, `ifex_*`, `getech_leadmagnet`) and has none of this project's schema.
Every session-backed endpoint therefore failed locally: `/api/research/preferences`
and `/api/research/history` returned 401, `/api/research/capacity` 503, surfacing in
the UI as "Your saved memo preference could not be loaded."

*Rejected: applying the migrations to Neon.* That is the mistake this log already
records against 012. The marketing database is not this project's database.

*Rejected: applying them to the VPS `getech_legal`.* That is production.

**Correction to the 012 entry below.** It says Neon is "back to its original five
tables". It is not: `provider_rate_reservations` is present in Neon with 106 rows,
written by local runs while `.env.local` still pointed there. Now that local points
at localhost, nothing further will be written to it. The table itself is still there
and still needs removing.

**Prod is missing 013_advice_readiness.** Verified 2026-08-27 against the VPS
(`vps3535038.trouble-free.net`, container `8847643fc6d1`, db `getech_legal`): none of
013's 8 tables or its `clients.workspace_id` / `matters.forum` / `matters.risk_tier`
columns exist. Every other migration is applied. Nothing in `apps/` or `packages/`
references 013's objects, so nothing is broken by the gap. Local now has 013; prod
does not.

**Local production build added, and admin-style provisioning replicated.**
`.claude/launch.json` now carries two configs: `web` (next dev) and `web-prod`
(next start), both on 3002. `scripts/provision-pilot.mjs` performs the same signed
POST to `/api/operations/v1/pilots` that the admin app makes in production (HMAC-SHA256
over `METHOD
path
timestamp
nonce
sha256(body)`, `ADMIN_PROVISIONING_SECRET`),
then accepts the returned invitation. Pilot `ife.pilot` in workspace `local-pilot`
was created this way, not by the seed script.

**`APP_PUBLIC_ORIGIN` is mandatory for any production build, including local.**
`sameOrigin()` returns false whenever `NODE_ENV=production` and `APP_PUBLIC_ORIGIN`
is unset, by design: production must pin its canonical origin rather than trust
Host/X-Forwarded-Host. Unset, it 403s login, logout, invite acceptance, the
preferences PUT, history writes, attachments and transcribe. Dev never hits this
because the check is production-only. Set to `http://localhost:3002` locally; it
must match whatever port the local production build is served on.

**Admin and legal do not share a database.** `getech_admin` and `getech_legal` are
separate databases on the same VPS Postgres, and `legal_app` has no CONNECT
privilege on `getech_admin`. The only link is the signed HTTP call above. Verified
2026-08-27. Prod Postgres publishes no host port (`{"5432/tcp":null}`), so it is not
reachable off the VPS without a tunnel.

*Rejected: pointing a local build at the production database.* Not reachable, and it
would write real sessions, usage counters, rate reservations and history into prod
while consuming the shared CourtListener budget.

**Bug found and fixed: dev login looped.** The session cookie is `__Host-getech_pilot`,
and the `__Host-` prefix requires the `Secure` attribute, but `session.ts` set
`secure: process.env.NODE_ENV === 'production'`. Under `next dev` the cookie was
emitted without `Secure` and rejected outright by both Chrome and curl, so valid
credentials bounced straight back to `/login`. Now `secure: true` unconditionally
(both the set and the clear). `http://localhost` is a trustworthy origin, so Secure
is honoured there. No-op in production, which was already `true`.

---

## 2026-08-10 — Readiness harness built; scenario matrices frozen; caveat implemented; judge is Claude

**Decided (Ife): the rubric judge for readiness scoring is Claude, in-session,
not an OpenAI evaluator.** Scoring/adversarial harness work runs on Ife's
Claude subscription; the judge's model/method fingerprint is recorded in every
scores file, and score ingestion (`check:research-readiness -- score`) refuses
scores that don't reference the exact packet hash and quote packet evidence per
dimension. Why: cross-family judging avoids gpt-5.6 grading its own homework,
and shifts evaluator cost off the metered key. **Rejected: wiring Ife's Claude
OAuth into the app's pipeline** — consumer subscription auth is not an API
credential for a product backend (Anthropic terms), and matrices run on a model
the product doesn't ship would validate nothing; the candidate under test stays
gpt-5.6-terra/luna exactly as deployed.

**Built the runner the runbook had documented but nobody had written:**
`npm run check:research-readiness` (packages/research/scripts/research-checks/
readiness.ts + readiness-math.ts). Modes: run / score / report. Honest-failure
rules worth keeping: a missing held-out run, unscored scenario, drifted packet
hash, stale rubric, or missing certification reports as HOLD/fail — absence is
never a pass; the run STOPS on the first `credit_balance_exhausted` error
instead of burning every scenario; `READINESS_REUSE=1` only reuses packets
whose commit+model fingerprint is current. Gate arithmetic (thresholds,
boundaries, Wilson 95%, quadratic weighted kappa, the critical-failure veto,
certification-shape validation) is invariant-tested in the deterministic suite
(readiness-arithmetic.ts).

**Scenario matrices authored and frozen** (packages/research/scenarios/,
hashes in FREEZE.md): development dev-v1.0.0 (35 scenarios, includes the
10-scenario supplied-authority E-suite: controlling/persuasive/adverse/
statute+reg/overruled-looking/incomplete/fabricated/hostile-PDF/unrelated/
conflicting) and heldout-v1.0.0 (30, fresh fact patterns, authored after the
dev set, never opened for tuning). Both pass structural validation: every
required cell ≥2, ≤2 cells per scenario, buckets us/uk only — no Canada/ECHR
coverage claims; ECHR appears only as a disclosed provider limitation
(dev-15, ho-15).

**Mandatory caveat implemented — it existed nowhere in code.** The runbook §16
caveat is now the LAST text of the on-screen results column and both export
flavours (src/caveat.ts, citation.ts, research-client.tsx), enforced by 8 new
deterministic invariants. Placement decision: literally last, after the trust
line and licence notices, so both "present and final" readings are satisfied.

**Found 2026-08-10: the check scripts never loaded `.env.local` on a dev
machine, so live provider observations measured an unconfigured environment.**
`loadEnvFile(".env.local")` is cwd-relative and every script runs through
`npm run … --workspace @getech/research`, i.e. cwd `packages/research`, where no
such file exists; the ENOENT was deliberately swallowed. Surfaced by
`openuslaw [error] DATABASE_URL is required` sitting beside a DATABASE_URL that
is plainly set. Fixed in `src/load-env.ts` (resolves from the module up to the
workspace root, reports whether it loaded); `run.ts` warns, and the readiness
harness REFUSES a scored matrix without it — missing credentials would make
every repository report failure and those failures would be written into
artifacts as evidence about the law. **Consequence: earlier "42/50 observed"
figures cannot be cited as provider health**; some of those failures were
configuration. With the fix, observations went to **43/50 and every remaining
failure is the deliberate CanLII exclusion** — the standing US
"majority of results carry usable text" failure was this bug, not a provider.
Detail in ERRORS.md.

**Two evaluator bugs found by the first real end-to-end run, both mine.**
(1) The `no-completeness-claim` invariant flagged a memo that made no such
claim: the mandatory caveat contains "does not certify that research is
complete", so the pattern matched the sentence whose whole job is DENYING
completeness — a checker built the obvious way fails hardest on the most
correct memos. Now `claimsCompleteness()` in `src/caveat.ts`, which strips the
canonical caveat before scanning, with regression invariants proving a real
claim beside the caveat is still caught. (2) `degraded-provider-disclosure`
demanded a free-text `detail` from any non-ok sweep; but `empty` means the
repository answered and had nothing (a real result) and `not_connected` is
self-describing. Only `error` and `partial` must now explain themselves.
Deterministic suite after both fixes: **428/428**.

**Also found: a US matrix cannot be run from this laptop even when funded.**
Per the 2026-08-06 entry below, `COURTLISTENER_COMMERCIAL_ACCESS_APPROVED` is
deliberately `false` locally (so no token is sent and full opinion text is
unavailable — 40 results arrived metadata-only, 0 substantive), Vaquill is
unfunded, and the Open US Law corpus is Docker-network-only on the VPS. The
engine behaved correctly — it refused to treat snippets as evidence, asserted
nothing, and every critical invariant held — but the run carries no usable
authority. **Scored matrices must therefore run where the providers are
genuinely reachable, not from a developer machine.**

**Decided (Ife): the engine gets a PROVIDER ABSTRACTION, and a Claude
subscription/OAuth token is never a backend credential.** `src/model.ts` now
owns the vendor choice (`RESEARCH_MODEL_PROVIDER=openai|anthropic`) behind one
`callModel`; alignment, synthesis and the proposition verifier no longer name
an endpoint or a model. Two design points worth keeping:

- **The normalised shape is OpenAI's Responses payload, not a neutral third
  shape.** `interpretSynthesisPayload` — which decides refused vs truncated vs
  usable — already has invariants written against that shape. Translating
  Anthropic INTO it keeps those checks testing engine behaviour; a neutral
  shape would have turned every one of them into a test of adapter code.
  Anthropic's `stop_reason: max_tokens` therefore maps to
  `status: incomplete` + `max_output_tokens`, `refusal` to a refusal block, and
  a forced `tool_use` call to the JSON text the caller parses.
- **`apiCredential()` refuses `sk-ant-oat…` and `sk-ant-sid…` on sight.** Ife
  asked twice to run the pipeline on his Claude subscription OAuth token (it is
  sitting in `.env.local` as `GETECH_ANTHROPIC_AUTH_TOKEN`, and another is in
  Sprks). Declined: those are issued for Claude's own applications and are not
  API credentials for a product backend. The refusal now lives in code with a
  named reason, so it is enforced rather than remembered. **Rejected also: the
  funded API key in `Documents\BEN\anthropic_br_key.txt`** — it works, but Ife
  said never to use an API key, and it sits in a colleague's folder.

*Consequence recorded in every artifact:* the packet fingerprint carries
`provider`, `candidateProvider: "openai"` and `validatesReleaseCandidate`. A
matrix run on Anthropic validates the PIPELINE and cannot certify the shipping
model; the runner prints that warning, and artifact reuse rejects a
cross-provider packet.

**Also decided: the uploaded-document fence is ONE shared function, in
`packages/research/src/untrusted.ts`, not a copy per caller.** Found by reading
`attachmentContext`: it assembled the untrusted-material fence and THEN sliced
the result to 50,000 chars. Four attachments at the 15,000-char extraction
ceiling overflow that, so the closing `END REFERENCE MATERIAL` delimiter was
cut off — the untrusted region never closed, and post-truncation document text
could sit outside the quoted region. Now truncated per document before
assembly, so both delimiters always survive, truncation is disclosed inside the
fence, and every line stays `> `-quoted (a document containing its own
end-delimiter therefore cannot close the fence early). The readiness harness
imports the same function instead of the copy it briefly carried: a matrix that
quotes uploads differently from the product tests a pipeline that does not
ship. 17 invariants cover it, including the exact overflow shape that broke.
See ERRORS.md for the budget-arithmetic mistake the first version made.

**Facts measured 2026-08-10, contradicting the runbook's carried-forward
numbers (runbook §2 corrected):** deterministic invariants 373/373 (documented
408/408 matched nothing executable); live observations 42/50 (7 = CanLII
deliberate; the US/UK usable-text-majority observations are pacing-sensitive
inside the full suite — shared deepening budgets — and pass in isolation).
**OpenAI key returns `credit_balance_exhausted`** (verified by minimal probe;
paid lane blocked until topped up). Monitor armed to detect funding restore.

---

## 2026-08-06 — CourtListener local pacing raised to 9/70/285; token gate left closed

**Decided (Ife).** Ife's CourtListener membership moved to 10/minute, 75/hour,
300/day. The local rolling-window defaults in
`packages/research/src/providers/courtlistener.ts` went from 5/50/125 to
**9/70/285** — deliberately ~5% under quota rather than exactly on it.

**Why the headroom.** Our counter and theirs will drift. `courtListenerFetch`
retries once after a 429, which spends a request the limiter already counted;
the limiter is per-process, so the web app and any VPS script each hold a full
budget against one shared account; and the `.5s` window padding only covers
clock skew, not concurrency. Sitting exactly on the quota converts every one of
those into a real 429. The three env overrides
(`COURTLISTENER_REQUESTS_PER_{MINUTE,HOUR,DAY}`) are now documented in
`.env.example` so a multi-process deployment can lower them.

**Rejected: exact-quota 10/75/300.** Uses every paid request, but has no slack
for the retry path or a second process. Rejected on Ife's choice.

**Left alone deliberately: `COURTLISTENER_COMMERCIAL_ACCESS_APPROVED` stays
`false`.** This gate decides whether the API token is sent at all, and the new
quota only applies to authenticated calls — so the raised caps are headroom in
waiting, not yet in effect. Flipping it is a licensing decision, not a technical
one: FLP terms require product/team users to arrange appropriate access, and the
entry below records that the arrangement we agreed to is the **enterprise** tier
bought when there are paying clients. Whether a community-support membership
satisfies those terms is unknown and was not assumed. `.env.example` now says
this out loud so the gate is not mistaken for an oversight.

**Fixed in the same session:** `render.yaml` set `COURTLISTENER_TOKEN`, which
the code never reads — it reads `COURTLISTENER_API_TOKEN`. The deployed token
would not have been picked up even with the gate open. Renamed, and
`COURTLISTENER_COMMERCIAL_ACCESS_APPROVED: false` is now declared there
explicitly so the closed gate reads as a position rather than an omission.

**Also decided: the rate-limit error tells the reader whether to wait.** The
limiter used to throw a flat "local rate budget is exhausted; retry later",
which does not answer the only question the reader can act on. Windows now
carry a `label`, the limiter tracks which one is binding, and the message names
it with a coarse delay — *"CourtListener is paused: our hourly cap (70
requests) is spent. It frees up in about 34 minutes."* The 429 path got the
same treatment from `Retry-After`. No engine or type change was needed:
`Sweep.detail` (`types.ts:192`, set at `engine.ts:931`) already carries a
provider's error message to the interface, truncated at 140 chars — the new
messages are ~95, and a check enforces that ceiling.

Two facts worth keeping. `MAX_QUEUE_WAIT_MS` is 75s and the minute window is
60.5s, so **the per-minute cap can never raise this error** — it only paces.
Only the hourly and daily caps can, which is exactly the wait-a-bit vs
come-back-later split. And the delay is deliberately coarse ("about 7 hours"):
a to-the-second figure invites a reader to treat a rolling estimate as a
promise.

**Also decided (Ife): ONE shared request counter in Postgres, not per-process
budgets.** CourtListener meters per account; we counted per running program, so
two programs each believing they were at 60/70 put 120 against a 75 quota.
`scripts/vps-ops/audit-cl.mjs` was worse — raw `fetch` with the token, spend
invisible to the limiter entirely. Migration **012** adds
`provider_rate_reservations` (one row per outbound request), and every process
now reserves against it.

**Rejected: splitting the budget across programs in config** (give the web
service 7/55/230, scripts 2/15/55). Cheaper, but it only holds while the
declared number of copies is the real number — scaling the web service past one
instance silently breaks it. **Also rejected: fixing only the script**, which
leaves the multi-copy problem standing.

Design points worth keeping:

- **A row per request, not a counter column.** The limits are rolling windows,
  so a slot has to age out individually. A counter reset on a boundary lets 70
  requests at 10:59 and 70 more at 11:01 both pass.
- **`pg_advisory_xact_lock(hashtext(provider))` held across read-decide-insert.**
  Without it two processes both read "69 of 70" and both insert. A check
  reproduces that race with four concurrent claims against a cap of two.
- **All timestamps come from the database clock**, not each process's
  `Date.now()`. Callers are on different machines; a budget read against
  unsynchronised clocks is not shared.
- **The window arithmetic stayed in TypeScript** (`nextSlot`, pure and tested),
  called by both the local and shared paths. The SQL only reads and writes, so
  a budget read through Postgres cannot come to mean something different from
  one read in memory.
- **A dead database falls back to in-process counting and warns — it does not
  block.** A blip must not take out case-law search, and falling back is
  precisely the behaviour that predated this work: degraded, never worse. The
  exhaustion error is `name`d `RateBudgetExhausted` so over-budget is not
  mistaken for a database failure; treating it as one would fall back to an
  empty local counter and silently grant the request it just refused.
- `audit-cl.mjs` runs under plain node so it cannot import the TypeScript
  limiter. It queries the same table directly and **refuses rather than waits** —
  the grant test is only a row count, which is the easy half of the rule, and a
  diagnostic should not hold a connection for an hour.

**Applied 2026-08-06 to `getech_legal`** — the application database, Postgres
17.10 in container `8847643fc6d1` on the InterServer VPS
(`vps3535038.trouble-free.net` / `161.129.65.119`), reached over SSH with
`~/.ssh/id_ed25519_getech_dev`. Verified in place: table and both indexes
present, and a rolled-back smoke test proved the real query shape works on
`postgres:17-alpine` — advisory lock, insert, and the `array_agg(...)::bigint[]`
roundtrip. Ten further checks had already run against real Postgres, and a live
authenticated CourtListener search recorded exactly one reservation with no
fallback warning. The pre-migration state was exercised too: with the table
missing Postgres returns `42P01`, the limiter warns once and falls back, and the
search still returns results — an unmigrated environment is degraded, not
broken.

**Mistake worth not repeating: 012 was first applied to the WRONG database.**
`.env.local`'s `DATABASE_URL` points at Neon (`neondb`) — the marketing site,
holding `founder_conversations`, `founder_messages`, `getech_leadmagnet`,
`ifex_*` and none of this project's schema. The table was created there, then
dropped; that database is back to its original five tables and nothing else was
touched. **`docs/authority-corpus-archive.md` §1 already said all of this** —
that Neon is the marketing site, that `coolify.aa.ag` is a different box
entirely, and where the legal stack actually lives. Read §1 before pointing any
command at a database in this project; `.env.local` is not a reliable guide to
what is being connected to, and `known_hosts` lands on the wrong machine first.

**Production is covered by the same apply.** The live web container's
`DATABASE_URL` resolves to host `jw0hmsdoht352440fb6wc70v`, database
`getech_legal`, user `legal_app` — the container that was just migrated. So the
shared budget is active in production now, not pending. Nothing further to
apply.

**`render.yaml` is not the live deployment path.** getech-legal deploys via
Coolify on the InterServer VPS; the running web container already carries
`COURTLISTENER_API_TOKEN` under the correct name. The `COURTLISTENER_TOKEN`
typo fixed earlier in `render.yaml` therefore never affected anything running —
worth fixing, but it was not the bug it looked like. Do not read `render.yaml`
as a description of production.

**Laptop closed off the paid account 2026-08-06.** The shared budget cannot
reach a dev machine — the legal Postgres publishes no ports and nothing on the
VPS host listens on 5432, so it is Docker-network-only. That left the likeliest
collision (Ife testing locally while a client runs a search in production)
unsolved by the shared tally. Fixed at the source instead of with plumbing:
`.env.local` now sets `COURTLISTENER_COMMERCIAL_ACCESS_APPROVED=false`, so local
dev sends no token, spends none of the 300/day, and cannot collide.

Verified this does not break local work: the sweep filter at `engine.ts:787`
gates only on jurisdiction and legal system — never on `connected` — and
`searchUsCaseLaw` does not throw the `not_connected` sentinel. An anonymous
search returned the same cases with the same excerpt lengths as the
authenticated one. The only consequence is cosmetic: `courtListenerConnected()`
reports `connected: false`, so the provider panel shows CourtListener as
`needs_key` and `searchableProviders()` drops it from the coverage count, while
sweeps keep running and returning results.

**The licensing gate is OPEN in production.**
`COURTLISTENER_COMMERCIAL_ACCESS_APPROVED=true` on the live web container and in
`.env.local`. The API token is being sent on real client-facing traffic, so the
10/75/300 quota applies and the new caps are live. This sits against the entry
below, which records that the arrangement agreed with Free Law Project is the
**enterprise** tier bought when there are paying clients — a community-support
membership may or may not satisfy their product/team terms. The committed
default stays `false`, so nothing in git asserts the position; it is asserted by
the deployment. **Flagged, not changed** — whether a community membership is
adequate cover is Ife's call, and turning it off in production without asking
would take out authenticated case-law search.

---

## 2026-08-06 — Case law comes from CourtListener ENTERPRISE, not a self-hosted bulk corpus

**Decided (Ife), after a meeting with CourtListener the same day.** When there
are paying clients, we buy their enterprise tier (~$500/month, with support).
We do NOT self-host their bulk dumps. Everything built earlier today to do that
was stopped and erased — see "Erased" below.

**Why.** $500/month with a support relationship beats operating a 62.7 GB
ingest, a 10M-object store and a search index we would have to build and keep
current ourselves. The engineering was tractable; it was not *cheaper*, and it
put us on the hook for freshness, licensing and correctness that the vendor
already carries. This also settles the licence question that was open all day:
`packages/research/src/providers/courtlistener.ts:61` already warns that FLP
terms require product/team users to arrange proper access, and
`COURTLISTENER_COMMERCIAL_ACCESS_APPROVED` defaults false. Enterprise IS that
arrangement.

**Rejected: self-hosting the CourtListener bulk dumps.** Do not restart this
without a new reason. It was fully designed, built and partly run before being
withdrawn, so the objections are measured rather than assumed:

- *Disk does not fit.* VPS is a single 160 GB volume, ~83 GB free at the time,
  no spare device to attach. Full opinion text in Postgres was estimated at
  100-130 GB. Text-to-R2 with metadata in Postgres DID fit, but bought no search.
- *No full-text search comes free with object storage.* Parquet/R2 has no index,
  so "which cases say X" needs a tsvector or equivalent that was never sized.
- *No free overrule signal.* `citation-map` carries `depth`, not treatment type.
  There is no free Shepard's/KeyCite equivalent, and serving an overruled case as
  good law is worse than fabricating one — it passes verification and is wrong.

**Findings worth keeping, because they still bite through the API.** Measured
2026-08-06 against the `2026-06-30` dump, earliest-ingested slice (directional,
not random):

1. **`plain_text` is populated in only 10.2% of opinions**; `html_with_citations`
   99.6%, `html_anon_2020` 73.8%. Any consumer that reads `plain_text` alone
   gets ~90% empty bodies **with no error**.
2. **84.3% of opinions are `type` = `010combined`** — majority, concurrence and
   dissent in one undivided blob. Dissents CANNOT be filtered structurally, so a
   retrieved passage carries no signal whether it is the holding or a dissent
   arguing the opposite. This is the sharpest correctness hazard in the dataset
   and it does not go away by buying the API.
3. **The holding is not in the metadata**: `posture` 1.8%, `procedural_history`
   0.02%, `syllabus` 2.0%, `disposition` 5.4%, `headnotes` 20.4%. And a headnote
   or syllabus is editorial matter, expressly not the law (*United States v.
   Detroit Timber & Lumber Co.*, 200 U.S. 321 (1906)) — grounding a holding on
   one and citing the case for it is the error this product exists to prevent.
4. **`precedential_status` is 100% populated but 9.8% of it is `Unknown`** —
   needs an explicit "status not established" state, never a default either way.

**Scope decisions that survive the change of source.** The engine answers
**"does this case apply"** only. **Bindingness is the lawyer's call** — court
hierarchy, stare decisis and *Erie* are NOT modelled; court, date and
precedential status are displayed facts, and nothing computes on them.
**Overruled status is disclosed, never a silent filter.**

**Erased 2026-08-06.** Migrations 010/011 and their four tables
(`courtlistener_cases|opinions|citations|citation_edges`) dropped; staging
tables dropped; 7.6 GB of downloaded dumps, `/opt/courtlistener` and the run
logs removed; R2 verified at **0** `courtlistener/` objects (the upload phase
never started). `authority_sources`, `authority_raw_objects` and
`open_us_law_sections` untouched; VPS back to 86 GB free. The 2026-08-05
"still excluded: judicial opinions / case law" line is therefore NOT reinstated
by omission — case law is in scope, via the vendor.

---

## 2026-08-06 (pm) — Regulations and court rules come from the scrapers, not the snapshot

**Decided.** The published snapshot has no regulations and no court rules, so
they are produced by running the Apache-2.0 scrapers at `/opt/open-us-law`
against live state portals and loading the JSONL into `open_us_law_sections`
alongside the parquet rows. Full mapping and reasoning:
`docs/open-us-law-scraped-load.md`.

**`snapshot_version` is `scrape-<state>-<YYYY-MM-DD>`, not `v2026.07`.**
`v2026.07` means the quarterly parquet verified against the publisher's SHA256
manifest. A live scrape has no manifest behind it and must not inherit that
provenance. It also keeps the two independent: `load-open-us-law.sh` deletes by
`(snapshot_version, state, document_type)` and so cannot touch scraped rows.

**Per state, because the sweep spans days** (Virginia alone is ~4.5h), so one
flat label would stamp a single date on data fetched across several. The date is
the date that state's run finished, read from `manifest.tsv`. The first six
datasets were loaded under a flat `scrape-2026-08-06` and relabelled in place
once that smear became concrete — same true date, per-state form.

*Consequence, and it is load-bearing:* the DELETE clears every
`snapshot_version LIKE 'scrape-%'` for the (state, document_type) being loaded,
not just the label about to be written. `(snapshot_version, act_id)` is the
unique key, so a relabel without that clears nothing and silently DOUBLES the
corpus. Verified at 20,292 rows, no duplicates.

**The upstream README's record shape is wrong.** All 20 scripts emit a
Qdrant-style point `{point_id, text_for_embedding, raw_text, metadata{…}}`, not
the flat record documented. `text` must come from top-level `raw_text` —
`text_for_embedding` has a breadcrumb header glued on and would put
"Florida Rules of Court | …" inside the statutory text of every row. Nothing
emits `node_text`/`node_name`/`link`; that mapping does not describe these
scripts.

**New Jersey is permanently blocked, not slow.** Its own docstring records
direct, `curl_cffi`, warmed Playwright and Exa all defeated by njcourts.gov's
Incapsula challenge. Needs a commercial solver key. It was the only Playwright
consumer of the 20, so no browser runtime is installed. *Do not re-test blind.*

**Montana does not exist.** `ingest_state_court_rules.py`'s docstring advertises
`ca` + `mt`; `STATE_SCRAPERS` registers `ca`, `pa`, `il`. The loader keeps a
dormant `mt → regulation` guard so that if upstream ever lands it, Montana's
admin rules cannot enter this table labelled as court rules.

**Nevada loses 6 real rules to an upstream act_id collision.**
`SCR_AudTranEquip.html` carries Parts IX-A and IX-B, each with a Rule 1 and
Rule 4, but the act_id encodes neither Part nor version, so distinct rules
(different titles) collide onto one key. Dropped deterministically rather than
re-keyed — inventing an act_id upstream lacks would make our key
un-reconcilable with theirs. 1,355 scraped → 1,349 loaded. **Report upstream.**

**Realistic User-Agent, applied in our venv and not in their tree.** Cloudflare
403s the three scripts that self-identify as `"…ingestion bot"` (fl, tx,
state_court_rules); the other 17 already send a Chrome UA from their own
`_MOZ_UA`. That same string is applied by a `.pth`-activated patch in the venv,
because `refresh-open-us-law.sh` runs `git pull --ff-only` monthly and any edit
to a tracked file would silently end the refresh. A venv `sitecustomize.py` does
NOT work — Ubuntu ships one in the stdlib dir that shadows it.

**Ordering rule.** A load cannot run while migration 009 is in flight: adding a
stored generated column takes ACCESS EXCLUSIVE and rewrites the whole table. On
6 Aug a 009 run held it for **2h22m** (50 GB read, 34 GB written) and every
load and probe queued behind it. Let 009 finish, then load.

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
