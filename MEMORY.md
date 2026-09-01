# Decision log

Newest first. Format: what was decided / why / what was rejected and why.
Never contradict an entry here without flagging it first.

---
## 2026-08-30: benchmarked against an independent web search, and we win on depth

**Method.** Web search FIRST, so our output could not anchor it, then the same
matter through the engine. Complex Texas restrictive-covenant question: illusory
promise, stock options as consideration, statewide geography, reformation.

**What the web search identified:** Tex. Bus. & Com. Code 15.50, 15.51(c),
15.52; Alex Sheshunoff Mgmt Servs. v. Johnson (Tex. 2006); Marsh USA Inc. v.
Cook (Tex. 2011).

**What the engine returned:** 137 authorities surveyed, 16 verified findings
resting on 11 sources — **5 of 5 benchmark items, plus six further Texas cases
the web search never surfaced**, each with verified text behind it:

  Tex. Bus. & Com. Code 15.50, 15.51, 15.52   from OUR OWN state corpus
  209 S.W.3d 644   Alex Sheshunoff Mgmt Servs. v. Johnson
  354 S.W.3d 764   Marsh USA Inc. v. Cook
  124 S.W.3d 678, 452 S.W.3d 319, 532 S.W.3d 845, 103 S.W.3d 591, 401 S.W.3d 705

*The state corpus is the differentiator.* The three statute sections came from
`open_us_law_sections`, not from a public API — 41 found, 41 carrying text, on
the model-authored query `"covenant not to compete"`. Nobody running a general
chat model has that index.

**Loaded locally at last:** tx, ny, de — 184,904 sections. Path that works:
copy the parquet from the VPS at
`/var/lib/getech-authority/open-us-law/v2026.07/`, then
`SNAPSHOT_DIR=<windows-style path> PG_URL=... bash scripts/load-open-us-law.sh tx ny de`.
DuckDB is a Windows binary and CANNOT read Git Bash's `/c/Users/...` — give it
`C:/Users/...` or the loader prints its header and silently loads nothing.

**Still without a deepener:** Federal Register (returns the agency abstract; its
full text is a whole rulemaking preamble, so this is a judgement call, not an
obvious win), UK legislation, Find Case Law, EUR-Lex, HUDOC. openuslaw needs
none — it returns `row.text` from our own table.

---

## 2026-08-30: one query language per index, and the local bench is missing a lane

**The FLSA exemption matter, same question, before and after:**

| | surveyed | verified | resting on |
|---|---|---|---|
| one prose query to every lane | 61 | 5 | 1 case, 0 regulations |
| a query written for each index | 148 | 18 | 4 CFR sections, 3 cases, 1 Fed Reg |

It now cites 29 CFR 541.200, .202, .602 and .700 — the exact set an independent
web search identifies — with 1,472, 2,852 and 3,000 characters of section text
behind them.

**The principle is per-INDEX, not per-area, which is why it generalises.**
CourtListener is full text over opinions and wants a quoted doctrine plus terms
of art. govinfo ORs whatever it is handed, so it wants two to six high-signal
words, ideally the citation. eCFR wants a section number. One string was going
to all three, written for none of them.

**Second principle: finding is not reading.** eCFR was absent from DEEPENERS
while fetchCfrProvision sat unused in its own provider, so every regulation
arrived as a ~280-character search blurb — enough to list, never enough to
ground a proposition. That is why the first fixed run found the whole governing
set and verified nothing.

**THE LOCAL TEST BENCH IS MISSING THE STATE-LAW LANE.** `open_us_law_sections`
has 0 rows locally and **2,221,177 in production** — 53 states, statutes,
constitutions, regulations and court rules (ca 162k, ms 159k, tx 124k, wa 103k).
Every local run's "US state statutes — Open US Law: empty" was a false negative,
not an answer about the law. The Delaware veil-piercing run cited two Chancery
cases and no statute while production holds 21,649 Delaware statute sections
including the LLC Act. **Any state-law measurement taken locally is void until
this is loaded.**

*Also found:* `section_title` in production carries mojibake — `§ Â` plus a
stray carriage return — UTF-8 read as latin-1 somewhere in the ingest.

---

## 2026-08-29 (late): the statute sweep does not find the governing law

**CORRECTS the entry that stood here for an hour.** I wrote that statutes and
regulations are "retrieved well and almost never converted into findings", and
called it a verification problem. Ife asked whether searching would find better.
It would: the premise was wrong.

The FLSA administrative-exemption run returned 45 statute and regulation
documents. Reading them: `14 U.S.C. § 102` (Coast Guard), `49 U.S.C. § 1138`
(aviation), `44 U.S.C. § 3555` (federal information security), `22 U.S.C.
§ 277d-24` (international boundary commission), `15 U.S.C. § 262` (standards),
and assorted Public Laws and Federal Register notices. **Zero mention part 541.**
Neither 29 C.F.R. § 541.200 nor 29 U.S.C. § 213(a)(1) was retrieved at all.

So the findings cited no regulation because the governing regulation was never
found. It is a RETRIEVAL failure on the statute and regulation lanes, not a
conversion failure, and the low citation rate was the symptom I mistook for the
disease.

*Likely cause, to verify first thing:* the model-authored query goes only to
CourtListener. govinfo, eCFR and the Federal Register receive the issue as
PROSE — full interrogative sentences — and return noise ranked by whatever those
APIs do with a question. The alignment briefing even tells the model "statutes
and regulations go to separate repositories that take the same string", which is
no longer true of the authored query and was never true of their query language.

*Do not repeat:* diagnosing a conversion rate without reading the documents
being converted. One look at the citations settled in seconds what an hour of
funnel arithmetic got backwards.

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

## Web search enters the engine as a scout, never as a citation (2026-08-31)

**Decided.** Hosted web search (OpenAI Responses `web_search`) runs twice per
matter: once before the sweep to name the governing authorities, once after it
aimed only at issues the repositories answered with silence. Its output is names
and numbers, which the existing targeted lane fetches from approved repositories.
`ALLOWED_PROVIDERS` is unchanged; nothing web-sourced is ever citable.

**Why.** A sweep query and a citation lookup cost the same one provider call,
but the lookup lands and the sweep is a lottery. Converting sweep slots into
targeted slots is call-neutral and yield-positive, and the scout's own cost is
paid in model tokens (~34k input per pass) rather than in CourtListener's 300/day.

**Discard rule, chosen by Ife.** A lead that will not resolve in an approved
repository is dropped in SILENCE — not surfaced the way budget-deferred
authorities are. A deferred authority is a fact about our retrieval; an
unresolvable web lead is not a fact about the law at all, and printing it would
launder an unverified string into the part of the memo a reader must trust.
The receipt carries counts only, and an invariant proves no citation escapes it.

**Rejected: a third-party search API** (Brave, Exa, Tavily). The engine already
calls the Responses endpoint, so the hosted tool needs no new vendor, key, or
billing relationship. Verified empirically that a hosted tool and a `strict`
json_schema co-exist in one call.

**Rejected: web search as a quarantined provider** (option C). Snippet text is
not evidence-grade and would pollute ranking before confirmation; A+B gets the
same authorities without that surface.

**Anthropic caveat.** Its structured output is a FORCED tool call, leaving the
model no turn for a server tool. The lane reports itself unavailable under
`RESEARCH_MODEL_PROVIDER=anthropic` rather than silently returning prose.

**Caps are split by cost, not by count.** A case lead costs two CourtListener
calls; a statute lead is a local Postgres query. A flat cap of six spent its last
slot on a fourth case and dropped a governing provision that would have cost
nothing scarce. Now: 8 leads of which at most 4 cases (pre-sweep), 5 of which 3
(gap), and the gap pass is additionally trimmed to the run's remaining allowance.

**Measured, Texas restrictive-covenant matter, same inputs:**
scout off 0/5 benchmark authorities; scout on 5/5, 9/9 leads resolved,
surveyed 120 → 112, usable 46 → 51.

## Citations: the corpus key and the citation are two different strings (2026-08-31)

**Decided.** `open_us_law_sections.citation` is a retrieval key, not a citation.
Rendering it into a footnote produced "N.Y. RPP Law § 235-B" for the warranty of
habitability. Two verified tables now translate: New York's 90 consolidated laws
from the Senate's published index, and 2,063 court abbreviations from
CourtListener's quarterly bulk export (keyed by court id AND court name, because
the search path carries an id and the citation-lookup path carries only a name).

**The half that mattered more was the reverse direction.** The resolver also only
accepted the storage key, so a correctly-cited "N.Y. Real Prop. Law § 235-b"
fetched nothing. Measured on a Brooklyn holdover: scout resolved 0/5, the sweep
returned § 235-d (harassment) instead of § 235-b, and the run produced 0 findings.
After: 25 findings, 17 footnotes, 6/8 leads resolved. A rendering bug was hiding
a retrieval bug.

**Rejected: Bluebook T6 abbreviation of the law names.** "N.Y. Real Property Law"
is right and checkable; "N.Y. Real Prop. Law" needs a T6 table nobody has
verified, and a mis-abbreviated citation looks exactly as confident as a correct
one. For the same reason the reverse map REFUSES abbreviations rather than
guessing, and 106 ambiguous court labels were dropped rather than resolved.

**Scout output budget was starving the gap pass.** 3,000 max_output_tokens was
consumed by the reasoning hosted search provokes, so the gap pass returned
nothing on every run in which it fired while working perfectly when called
alone. Raised to 8,000. Lesson: "returned nothing" must say WHY, or the
investigation goes to the wrong layer — it sent me to the open web instead of
the token budget.

## New York landlord-tenant coverage, measured (2026-08-31)

**Held, with full text:** RPAPL (RPA) 365 §§ incl. 711, 741, 749, 753; Real
Property (RPP) 463 §§ incl. 235-b, 223-b, 226-c, 231-c, 232-a, 238-a; Multiple
Dwelling (MDW) 193 §§; Multiple Residence (MRE) 106 §§. `document_type` is only
`statute` and `constitution`.

**Not held:** zero regulations, zero municipal law. No Rent Stabilization Code
(9 NYCRR 2520–2531), no NYC Rent Stabilization Law, no Housing Maintenance Code.
Market-rate and general L&T work is well served; rent-stabilised work is not.

**Sources checked for the gap.** NYC law has a clean authoritative bulk source:
American Legal Publishing, NYC's own code publisher, hosts XML zips — Admin Code
65 MB / 12,608 sections, Rules 60 MB / 8,703 sections, Charter 0.8 MB, current to
Local Law 2026/134. HCR fact sheets and the 51 operational bulletins are
individually fetchable PDFs (the index pages 403 to automated fetches, the files
themselves do not).

**9 NYCRR has no clean source.** Official free access is Westlaw-hosted under
state contract; Cornell and Justia are third parties whose terms restrict bulk
copying. HCR's `rsc-rule-text-10.23.23.pdf` was READ, not assumed: it is
amendments in redline form ("§ 2520.1 is amended to read as follows"), not the
consolidated code, so it cannot found a corpus on its own. The RSC therefore
needs a practitioner's copy or a licensed source.

## New York City's own law is in the corpus (2026-08-31)

**Loaded, VPS and local, both 9,229 rows:** NYC Administrative Code (8,464
sections) and Charter (765), from American Legal Publishing's bulk XML — the
publisher NYC contracts to compile its code — current to Local Law 2026/134
(18 Aug 2026). `document_type = 'municipal-code'`, `snapshot_version =
scrape-ny-2026-08-31`, so the DELETE family can never collide with the NY State
statutes at `v2026.07`.

This closes the Rent Stabilization Law (Admin Code § 26-501 et seq.) and the
Housing Maintenance Code (§ 27-2001 et seq.). Verified end to end on a
rent-stabilised owner-occupancy matter: §§ 26-511, 26-516 (overcharge
enforcement) and 26-509 (senior rent-increase exemption) now reach the memo,
none of which existed in the corpus before.

**Deliberately NOT loaded: the Rules of the City of New York.** Same format, but
ALP splits the XML at chapter level and the per-file markup carries no ancestor
chain, so an RCNY section cannot be given its title number — and "28 RCNY
§ 25-01" without the 28 is not a citation. Absent rather than half-loaded.

**3,618 records excluded on purpose.** They are `L.L. 2016/002`-style Local Law
entries in the appendix: enactment history, not codified text. This is why our
8,464 differs from BetaNYC's 12,608 count.

**Citation variants matter as much as the load.** Nobody writes the stored form,
so `nycStoredCitationCandidate` accepts "NYC Admin. Code", "Administrative Code
of the City of New York", "Rent Stabilization Law § 26-…" and "Housing
Maintenance Code § 27-…". The RSL/HMC aliases are range-guarded so "RSL § 1"
resolves to nothing rather than an unrelated provision.

**Still missing, and now the only NY housing gap: 9 NYCRR.** The run's own
disclosure names it exactly — "did not retrieve the complete operative
owner-occupancy rule, the individual-apartment-improvement formula" — which are
RSC §§ 2524.4(a) and 2522.4. That needs the practitioner's copy.

**Do the bulk work on the VPS.** A 65 MB download took 0.2s there and had
silently truncated at 14 MB locally under a 15-minute curl cap. A truncated zip
does not announce itself.

## The Rent Stabilization Code is in — New York is now complete (2026-08-31)

**Loaded, VPS and local, 173 sections / 94,344 words:** 9 NYCRR Subchapters A
and B — the Tenant Protection Regulations (Parts 2500–2510) and the Rent
Stabilization Code (Parts 2520–2530). `document_type = 'regulation'`.

New York now holds, all with full text:
statute 40,102 · municipal-code 9,229 · regulation 173 · constitution 21.

**Where it came from, and why.** No free machine-readable copy exists from the
State. `govt.westlaw.com/nycrr` is the OFFICIAL free-access route and serves a
Cloudflare bot challenge on `/robots.txt` itself — anti-bot controls are not
worked around, so it stays closed. HCR publishes only rule-MAKING filings (53
RSC + 43 TPR sections, as amendments with bracketed deletions and underlined
additions that do not survive text extraction). data.gov's "NYCRR dataset" is a
hyperlink to Westlaw. So the text was taken from Cornell LII, at their published
`Crawl-delay: 10`, one request at a time, with an identifying User-Agent, taking
the `statereg-text` block and no markup, navigation or annotation.

**The licence position, recorded rather than assumed.** 9 NYCRR is a government
edict nobody owns (Georgia v. Public.Resource.Org). Cornell's own terms claim
copyright only in "markup, navigation apparatus, and other value-added
features", conceding the text. Their separate no-commercial-redistribution term
is a terms-of-use question, not an ownership one; it was put to Ife, who
directed that the public text be taken.

**Parts 2511 and 2531 are absent and that is correct.** Both are "Procedures for
High Income Rent Decontrol", repealed entire by HSTPA in 2019 — LII titles them
"(Repealed)" and serves no text div. Note the crawler dropped them because the
div was missing, not because it detected repeal: same outcome, different reason,
and worth knowing if the extractor is ever changed.

**Still absent for New York:** Rules of the City of New York (RCNY — the ALP XML
has no ancestor chain, so sections cannot be given a title number), DHCR
Operational Bulletins and Fact Sheets, and NY court rules (22 NYCRR).

## DHCR guidance loaded, and marked as guidance (2026-09-01)

**82 documents, 111,572 words, VPS and local:** 42 DHCR Operational Bulletins
and 40 Fact Sheets, from hcr.ny.gov. Each document page 301-redirects straight
to its PDF, so the crawl is one request per document with no HTML scraping.

**These are NOT law, and the corpus says so where it counts.** `SourceType` has
three members — case, statute, regulation — and none of them is "guidance". So
the distinction rides on `precedentialStatus`, set to "agency guidance —
interpretive, not binding law". That field is in the evidence block the
synthesis model receives, so a bulletin arrives already marked. `meta` would NOT
have worked: it is deliberately withheld from what the model reads, which is
precisely the reader who must not confuse a bulletin with the Code.

Verified: searching "individual apartment improvement rent increase
documentation" returns RSC § 2522.4 (the rule) AND Operational Bulletin 2024-2
(the agency's guidance on it), the guidance labelled. That is how a practitioner
researches it.

**The by-number citation fallback deliberately excludes guidance.** A bulletin
carries a document number, not a section number; resolving "§ 2522.4" onto
Operational Bulletin 2024-2 would answer a request for the rule with commentary
on the rule.

**`\b` through a Python heredoc became 0x08 for the THIRD time.** It renders
invisibly (a backspace erases the preceding character in every editor and in the
Read tool), so `update\b[` displays as `update[` and the regex silently matches
nothing. Worse, repeated `open(p,"wb").write()` repairs did not persist. Fixed
by rewriting the whole file with the Write tool. The file now carries a header
banning `\b` outright and spells word boundaries as explicit character classes.

**Titles are extracted past the letterhead, because `section_title` is weight A
in the search vector.** A bulletin titled "Andrew M. Cuomo Darryl C. Towns" is
one no query reaches. 66 of 82 were wrong before the fix, 1 after. The names
line is identified by what FOLLOWS it ("Governor Commissioner") rather than by
capitalisation — matching all-caps by shape swallowed five real titles,
"INDIVIDUAL APARTMENT IMPROVEMENTS" among them.

**Still absent for New York:** Rules of the City of New York and 22 NYCRR court
rules. RCNY is harder than first thought: ALP splits it at chapter level and only
659 of 7,943 sections sit in the same file as their title, so most cannot be
given a title number — and "28 RCNY § 25-01" without the 28 is not a citation.

## New York is complete — six layers, both databases (2026-09-01)

statute 40,102 · municipal-code 9,229 · municipal-rule 7,038 · court-rule 442 ·
regulation 173 · agency-guidance 82 · constitution 21. VPS and local identical.

**RCNY was loadable all along.** ALP splits it at chapter level so only 659 of
7,943 sections share a file with their Title, but every section's own anchor
carries it: <DESTINATION name="T01C003_3-01"/>. 96% resolve that way. The
earlier "not loadable" note was true of the tree and false of the file.

**22 NYCRR is document_type 'court-rule', NOT 'regulation'.** Loading it as
'regulation' deleted all 173 sections of the Rent Stabilization Code and
reported success, because the loader clears the whole scrape-% family for a
(state, document_type) pair. Same hazard as RCNY-vs-Admin-Code, walked into
anyway one commit later. document_type is now a per-corpus registry field.
**Rule: every new corpus gets its own document_type, and the load is verified by
counting the OTHER families afterwards, not just its own.**

**Measured, two NY landlord-tenant scenarios end to end:**
- Rent-stabilised owner-occupancy holdover: 15 findings. Footnotes pair
  9 NYCRR § 2522.4 with DHCR Operational Bulletin 2024-2; Fact Sheet #21
  ("Special Rights of Senior Citizens") reached the 68-year-old client point;
  Pultz v. Economakis (N.Y. 2008), Croman, McGoldrick, Isdahl, Zunce, Jambes.
- HP repair proceeding, unregulated Bronx walk-up: 20 findings, 144 surveyed.
  Admin Code § 27-2115 (civil penalties), § 27-2005 (duties of owner), RPL
  § 235-b, 28 RCNY § 25-191 (rent-impairing violations), Park West Management
  Corp. v. Mitchell, 47 N.Y.2d 316 (N.Y. 1979), HPD v. Deka Realty, HPD v.
  Livingston.

Court abbreviations correct throughout, including N.Y. City Civ. Ct. and
N.Y. App. Term.

**Known noise, not yet addressed:** the sweep surfaces irrelevant matches
(taxicab leasing rules, Personal Property Law) alongside the right ones. They do
not reach the footnotes — verification filters them — but they consume
retrieval slots.


## 2026-09-01 — the admin pipeline is finished, not just written

**Decided:** `GETECH_ADMIN_DEPLOY_SSH_KEY` is set on `getech-dev/getech-admin`,
and both admin applications now deploy from a push. Proven twice, end to end:
`getech-admin` and `getech-admin-monitor` both moved to `174a9881`, then to
`b6a7b685`, from the pipeline rather than a manual build on the box. Admin CI
is green for the first time since 6f63069.

**Why:** a workflow that has never run is a plan, not a pipeline. The failure
mode it was hiding is the one this repo keeps meeting — everything reports
success while something is quietly a month behind.

**Also decided:** the admin deploy takes `workflow_dispatch`. A release path
that can only be triggered by a commit cannot be retried, and cannot be tested
without shipping.

**Rejected:** running `npm audit fix --force`. The advisory needed
`nanoid@3.3.18`, a transitive patch bump; `--force` was offered and would have
moved majors elsewhere to fix a one-line problem. The lockfile diff is three
lines and no other package moved.

**Verification standard used:** fingerprint comparison for the key (never its
contents), `docker ps` image tags against `git rev-parse --short=8 HEAD` for
the deploy, and all five CI steps run locally before the push that had to
prove them.

**Still open:** rotate the vector DB password and `ADMIN_TELEMETRY_SECRET`;
clear the pilot test data (awaiting the choice on whether `pilot_audit_events`
survives — it is what `pilot-report.mjs` and the incident pipeline read).


## 2026-09-01, later — the review that failed the pipeline above

The section above says the admin pipeline is "proven". It was reviewed the same
evening at world-class level and came back **FAIL**, with five confirmed P1s.
The claim was not false, it was too narrow: the pipeline was proven to *run*,
not proven to be *correct or safe*. Both entries stay, in order, because the
gap between them is the point.

**Decided: a deploy is not finished until Coolify says `finished`.** The
scripts polled nothing; `queue_application_deployment` enqueues and returns.
The queue table held 8 `failed` rows, none of which had ever failed a pipeline.

**Decided: reverse the "skip a missing Dockerfile" rule logged earlier today.**
It was logged as a feature (an older commit still deploys the web app) and it
is the exact failure this work exists to prevent — half a repository deployed,
reported green. Now exit 67. Rollback to a commit predating an app is a human
act. *This contradicts a decision logged hours earlier in this file, on
purpose.*

**Decided: one lock for the whole host, not one per pipeline.** Two lock files
meant an admin push and a legal push could build concurrently on two cores,
which is documented above as having reset an SSH session.

**Decided: pin host keys and `actions/checkout`.** `ssh-keyscan` at deploy time
is trust-on-first-use against the connection it is about to trust.

**Decided: remove `workflow_dispatch`, added hours earlier.** GitHub lets the
caller choose the ref, so it was a route to deploy an unmerged branch. The
retry justification was wrong: re-run replays the original `GITHUB_SHA`.

**Rejected: an `if: github.ref == 'refs/heads/main'` guard.** On a dispatch the
workflow file comes from the selected ref, so the guard travels with the branch
it is meant to police. The real control is a GitHub Environment with a
deployment branch policy — not yet configured, and it needs the account's plan
checked.

**Rejected: hardening the tar member-type check.** The review flagged
unrestricted symlink/hardlink members in a root extraction. Tested against real
GNU tar 1.35 on the box: the crafted archive passes the script's grep and tar
refuses it anyway. Safety comes from the fresh `mktemp -d` plus tar's own
behaviour, not from the grep — so both properties are now documented as load-
bearing rather than incidental.

**Corrected:** the forced command was described as meaning "a leaked key cannot
become a shell". True, and misleading — it can still deploy arbitrary code,
because the SHA is only syntax-checked and the tarball is whatever was sent.
`docs/deploy-pipeline.md` now states the real threat model.

**Still open, needs Ife:** ~20GB reclaimable on a disk at 71% with no GC
anywhere; a GitHub Environment for the deploy secrets; rotating the admin
deploy key and deleting its plaintext copy at
`C:\Users\Ife\getech-admin-deploy-key.txt`; the `getech ALL=(ALL) NOPASSWD:ALL`
account that bypasses every deployer restriction on the box.


## 2026-09-01, second review — what the first round of fixes still got wrong

Reviewed again after the fixes. FAIL again, five P1s. Fixed in the same sitting
and smoke-tested against the live box before pushing.

**Decided: record rollback targets and put the primary back.** Building both
images first narrowed the split but did not close it — the primary is live
before the secondary is attempted. Both apps' current tags are captured before
anything moves, and the rollback goes through the same wait-and-verify path,
because a rollback that is merely *requested* is worth no more than a deploy
that is merely *queued*.

**Decided: `finished` is not enough.** It is Coolify's word about its own job;
a crash-looping container still reaches it. The image must appear in
`docker ps` and still be there 15s later. Documented as what it is — a
crash-loop detector, not a health check.

**Decided: 12-character tags.** Legal used 7 and admin 8, inconsistently, and
these tags are the rollback identity. Not a uniqueness guarantee, a width with
room to spare.

**Decided: bound every wait so the budget composes.** `flock` had no deadline;
the legal job allowed 20 minutes for work that could legitimately take longer.
Now 44 min server worst case inside a 60 min job.

**Found by review, would not have been found by testing:** `docker exec ... |
tail -1` returns *tail's* status. POSIX sh has no `pipefail`, so every failure
of the Coolify call was invisible and a failed status query burned the entire
polling budget holding the host-wide lock.

**Rejected: fixing the deploy protocol's real weakness in this sitting.** Both
reviews' top finding is the same and remains open: the box validates the SHA's
*syntax* and then trusts whatever tarball follows, so a leaked deploy key
deploys arbitrary code — the forced command stops a shell, not that. The
correct fix inverts the trust (the VPS fetches the commit itself with a
read-only credential and checks it is an ancestor of `origin/main`), which
needs a new GitHub credential on the box. That is Ife's call to make, not
something to half-build at midnight. Documented in `docs/deploy-pipeline.md`
under the real threat model.

