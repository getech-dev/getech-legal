# ERRORS.md — approaches that failed, and what worked instead

## Burning the CourtListener day allowance on the check suite (2026-08-28)

**Didn't work.** Re-running `npm run check:research` to compare observed-check
counts while also trying to hold budget back for a live end-to-end run. The
suite contains live retrieval checks that call CourtListener, so each full run
spends real allowance from the same 300/day the product uses. Four comparison
runs plus production and worker traffic took the day window from 110 to 27, and
the live run then started with 27 left, came back `partial` with 8 sources
carrying text instead of 15, and synthesis correctly declined to write a memo.

**How it surfaced.** Not as an error. The run completed, reported honestly, and
produced nothing to test — which is the engine behaving correctly and the
experiment being worthless.

**What worked instead.** Wait on BOTH windows before starting a live run, not
just the hourly one: the hour refills in minutes and the day does not. And
treat `check:research` as something that costs provider budget — use the
targeted checks or reason from the invariants when the point is a code
comparison rather than a live measurement.

**Note for next time.** The account is shared with production and the worker, so
budget can vanish while you are not spending any. Read the usage endpoint before
committing to a live run, and prefer one well-timed run to three cheap attempts.

## `registry garbage-collect --delete-untagged` on OCI indexes (2026-08-28)

**Didn't work.** Reclaiming the private registry volume (6.4 GB, 21
`getech-legal` tags) by deleting the eleven oldest manifests via the API and
then running `garbage-collect --delete-untagged`. The volume fell to 516 MB,
which looked like a spectacular result and was in fact the failure.

**How it surfaced.** Verification, not the tooling. Every one of the ten KEPT
tags still listed and its index still resolved, but every child manifest under
it returned 404 — the images were unpullable. Nothing in the GC output said so;
it reported blob deletions and exited 0.

**Why.** Every image here is an OCI index whose per-platform manifests are
stored as ordinary revisions. registry 2.8.3 marks only what a tag points at as
reachable and does not descend into an index, so `--delete-untagged` treats the
children of a kept tag as garbage.

**What worked instead.** Compute reachability explicitly: whitelist the digest
each tag resolves to plus the child digests named inside those indexes, delete
every other revision by digest through the API, then run PLAIN
`garbage-collect`. Plain GC only frees blobs nothing references, so it needs no
opinion about indexes. 75 revisions, 30 reachable, 45 deleted; volume 6.4 GB to
3.8 GB with all tags intact.

**Notes for next time.**
- Take the tar of the volume BEFORE the destructive step. That backup is the
  only reason this was a detour rather than an incident.
- Verify by pulling. The first verification script tested a plain manifest's
  layer digests as manifests and an attestation's `subject` digest as a blob,
  and reported 15 broken children and 15 missing blobs that were all fine.
  `docker pull` of each tag answers the actual question in one line.
- A cleanup that frees far more than expected is a symptom, not a win.

## A cwd-relative env file under an npm workspace (2026-08-10)

**Didn't work.** `loadEnvFile(".env.local")` in the research check scripts, with
the ENOENT deliberately swallowed so CI could inject secrets directly. Every one
of these scripts is invoked as `npm run check --workspace @getech/research`,
which sets the working directory to `packages/research` — where there is no
`.env.local`. The file was therefore NEVER loaded on any developer machine, and
the catch made it silent.

**How it surfaced.** A provider report reading
`openuslaw [error] DATABASE_URL is required` next to a `DATABASE_URL` that is
plainly set, 119 characters long, in the root `.env.local`. Confirmed by running
the same loader from the workspace directory: ENOENT, `DATABASE_URL` absent,
while `OPENAI_API_KEY` was present from the ambient shell — a partially
configured environment, which is worse than an empty one because some things
work.

**What this invalidated.** Live provider observations were measuring an
unconfigured environment. Some of the standing "42/50 observed" failures are
therefore configuration, not upstream outage, and the earlier readings cannot be
cited as evidence about provider health.

**What worked.** `src/load-env.ts` resolves the file relative to the MODULE,
walking up to the repository root (the package.json declaring workspaces), and
returns whether it loaded. `run.ts` prints a warning when it did not; the
readiness harness REFUSES to run a scored matrix without it, because missing
credentials would make every repository report a failure and those failures
would be written into artifacts as though they were findings about the law.

**Note for next time.** The previous fix here has a comment saying it fixed
exactly this problem — `tsx --env-file-if-exists` silently leaving checks
without credentials. It did, for `npx tsx path/to/script.ts` from the root. It
did not survive being invoked through a workspace. **Never resolve a config file
against the working directory in a monorepo**, and never swallow a
config-not-found error: a credential that fails to LOAD must be louder than one
that is merely absent, because the first is a lie about what was tested.


## Reserving a budget AFTER measuring against it (2026-08-10)

**Didn't work.** `untrustedReferenceBlock` was written to fix exactly one bug —
the uploaded-document fence overflowing its 50,000-char budget and losing its
closing delimiter — and the first version overflowed the budget itself. It
computed `perDocument`, cut each document to it, and then appended
`"\n> [document truncated for length]"` (34 chars) to every truncated one. Four
documents therefore ran ~136 chars over the ceiling the function exists to
enforce. The single-unbroken-line case overran too: with no newline to cut on,
the fallback kept the full `perDocument` slice and still appended the note.

**What worked.** Reserve the note's length out of the per-document budget
BEFORE slicing: `room = max(0, perDocument - TRUNCATION_NOTE.length)`. The
constant is now named and commented at its definition so the reservation is
visible where the length is.

**Why it was caught.** The invariants were written before the fix was trusted,
including the exact overflow shape (4 documents at the 15,000-char extraction
ceiling) and the degenerate one (a single 80,000-char line with no newline).
Both went red on the first run. Had the checks only asserted "the block closes"
— the bug being fixed — the new overflow would have shipped green.

**Note for next time.** When a function's whole job is enforcing a limit,
assert the limit itself, not only the symptom that motivated the work. And any
string appended after a budget calculation has to be subtracted from that
budget first: measure, reserve, then cut.


## Embedding 2M sections before verifying 20 of them (2026-08-07)

**Didn't work.** A 2,046,009-section embedding run completed with **zero errors,
100% coverage, zero stalls and a clean status file — and every vector was
wrong.** Cost ~$20 and 7 hours, all scrap.

The bug was a one-line JavaScript hazard introduced hours earlier while fixing
something else:

```js
function inputFor(row, maxChars = MAX_CHARS) { ... }
const inputs = todo.map(inputFor);   // Array.map passes (element, INDEX, array)
```

`Array.prototype.map` passes the index as the second argument, which bound to
`maxChars`. Every row was truncated to **its own position in the batch**: index 0
got `text.slice(0, 0)` — an empty body, embedded on its heading alone — index 1
got one character, index 63 got sixty-three. When `inputFor` took a single
parameter this was harmless; adding the second parameter for a shrink-on-retry
fix silently weaponised the existing call site.

**Why nothing caught it.** A truncated input still returns a perfectly valid,
unit-normalised embedding. There is no error, no exception, no failed batch, no
missing row. Coverage was genuinely 100%. Every signal the pipeline reported was
green, because every signal measured *existence*, not *correctness*.

**What worked.** Comparing a stored vector against a freshly computed embedding
of its own text. Identical input to a deterministic model must give cosine
≈ 1.0; the stored vectors scored 0.52–0.96. The giveaway was that similarity
ROSE with batch position — index 0 worst, index 63 nearly right — which points
straight at per-row truncation by index.

Fixed with `todo.map((row) => inputFor(row))` and a comment at the call site
saying not to "simplify" it back. Added `scripts/verify-embeddings.mjs`, which
samples stored vectors, re-embeds their text and fails on any cosine below a
threshold — plus it reports whether mismatches cluster in low batch positions,
which is the fingerprint of exactly this bug.

**Note for next time — this is the real lesson.** Test on a few hundred rows and
VERIFY THE OUTPUT before committing a corpus-scale run. Not "does it complete"
— that was never in doubt — but "is what it stored actually correct". A
five-row check comparing stored against fresh would have caught this in under a
minute and saved seven hours and $20. Coverage is not correctness, and a green
run that measures only its own throughput proves nothing about its output.

Also added `EMBED_ACT_ID_PREFIX` to the embedder so a small scoped run is
possible at all — previously the only granularity was "the entire snapshot",
which quietly discouraged exactly the check that was needed.

## Millisecond retry backoff against a WAF (2026-08-05)
**Didn't work.** `ingest-delaware-authority.mjs` retried 5x with 700ms*i backoff
(max ~3.5s) and `build-delaware-provenance-manifests.py` used 2s*(n+1) (max 12s).
Both died on HTTP 403 from regulations.delaware.gov and legis.delaware.gov. The
retry budget was spent entirely inside a block that was still in force — the
Delaware regulation ingest crashed at 858/1,143.

**What worked.** Treat 403/429 as a distinct case with a 30s+ backoff
(`THROTTLE_MS`, growing 15s per attempt) rather than folding it into generic
error backoff. The manifest builder had this right all along (`delay = 20 if
status == 403`); the ingesters didn't.

**Note for next time.** Calibrate the rate before scaling a crawl, and calibrate
at realistic volume. 40 requests at 1.0s showed zero throttling; the earlier
failure was 2 workers at 0.4s (~2.5 req/s). One worker at 1.0s sustains ~0.8/s
end-to-end including throttle pauses. Also: a short calibration can under-report
a cumulative budget, so watch the throttle rate as the run proceeds.

## Scraping an Angular SPA for links (2026-08-05)
**Didn't work.** Both regulations.delaware.gov/register and
statutes.capitol.texas.gov return one fixed HTML shell for every path — 65,540
bytes and 250,874 bytes respectively — including obviously-invalid paths
(`/register/July2026`). Link-scraping finds nothing, and a completeness
threshold computed over the scraped set can still pass on a stale fallback
source, hiding the failure.

**What worked.** Load the page in a browser and read its own network calls, then
replay those endpoints from the VPS. That surfaced
`/api/register/monthlyRegister` and `/api/register/{path}/{pdfFileId}`.

**Note for next time.** Identical `Content-Length` across unrelated paths is the
tell. Check that FIRST on any new site, and always verify a "download" endpoint
returns the bytes you expect — Delaware's `/preview` serves a **PNG page image**,
not the PDF, and would have silently poisoned the corpus.

## 2026-08-06 — Cornell LII crawler (NYCRR / CCR)

**MSYS mangles bare `/path` arguments**
What didn't work: passing a bare absolute path like `/regulations/new-york` as a CLI arg under Git Bash — MSYS rewrites it to `C:/Program Files/Git/regulations/new-york`.
What worked: pass full URLs, or set `MSYS_NO_PATHCONV=1`.
Note for next time: any script taking URL-path arguments on Windows/Git Bash needs full URLs.

**Importing a module with top-level execution silently started a crawl**
What didn't work: `import`ing the walker module for a helper function executed its top-level code and began crawling.
What worked: guard entry points with `if (import.meta.url === pathToFileURL(process.argv[1]).href)`.
Note for next time: every long-running fetcher must be import-safe; a stray import can start unattended network activity.

**A trap test that only asserts `fake != real` is insufficient**
What didn't work: Cornell returns HTTP 200 and the corpus ROOT LISTING for fabricated ids — byte-identical across different fakes, so a difference check passes while the corpus fills with root-page copies.
What worked: a semantic gate — the page's own title must name the identifier the URL claims, compared on alphanumerics only.
Note for next time: "different from a known-good page" is not proof of authenticity. Assert self-identification.

## 2026-08-06 — Multi-agent crawl coordination (Cornell LII)

**Two crawlers sharing a rate limit: "be deferential" causes starvation, not sharing**
What didn't work: giving the peer a priority margin in a shared token bucket. The peer won ~5 of every 6 slots; the deferential agent waited 63s for a single request.
What worked: reserve a slot during the window when the peer is *provably ineligible* — peer becomes eligible at `last+10000`, so reserve at `last+9200` and write a forward-dated `last+10400`. The peer re-reads the clock after each sleep, sees the forward date, and defers. Closes the race rather than narrowing it. Measured: 11 requests / 120s combined against a 12-request budget, split 5/6.
Note for next time: fairness in a shared limiter needs an explicit reservation protocol. Politeness margins produce starvation.

**Single-instance guard defeated by a relative command line**
What didn't work: a kill filter matching on the staging path. The supervisor's own command line was relative (`tools/supervise.mjs`) so it never matched, and the pidfile had been deleted — two supervisors ran against one state file.
What worked: match on the script name, not the data path, and never delete the pidfile as part of cleanup.
Note for next time: verify a guard by actually attempting a second launch, not by reading the code.

**A walker that filters children by "descendant of parent path"**
What didn't work: California CCR sections are siblings of the title (`/regulations/california/1-CCR-250` alongside `/title-1`), so a descendant filter would have dropped 100% of sections while reporting a clean run.
What worked: confirm the leaf URL shape against a real document before building the walker; assert a non-zero child count per container.

## 2026-08-06 — Crash-loop supervisor and self-certifying status

**A supervisor restarting into a deterministic failure**
What didn't work: one 1967 AG opinion 404ing under its partition's filename convention threw and aborted all 18,837 items; the supervisor restarted seven times into the identical wall, hammering a rate-limited state server.
What worked: record per-item failures and skip them; fail the run only if the failure rate exceeds a threshold (2% default, 5% for that crawl). Supervisors restart only on non-deterministic exits.
Note for next time: `failed` runs showing `downloaded=0` with `unchanged>0` is the fingerprint of a crash loop, not a flaky network. Progress moves `downloaded`.

**Credentials on the command line vs inherited from the container**
What didn't work: passing `-e SOURCE_API_KEY=<value>` to `docker run` — readable via `ps` to every user on the host.
What worked: inherit secrets from the container's own environment; where a value must be injected, use a 0600 `--env-file` removed immediately after the run. Pass only non-secret config (source id, rates, thresholds) as arguments.

## State citations were unreachable by their Bluebook form (2026-08-31)

**What didn't work.** Diagnosing "the web scout can't fetch statutes" as a scout
problem. The scout was emitting exactly the right citation — `Tex. Bus. & Com.
Code § 15.50` — and three separate prompt-side theories (wrong format, missing
parts, subsection noise) were all wrong.

**What worked instead.** Reading the actual rows. The corpus stores
`tex. business & commerce code § 15.50`; exact match is the only path
`fetchStateProvision` accepts, and the Bluebook abbreviation everyone actually
writes never matched it. Enumerating every distinct code name per state then
showed the problem was general and worse than Texas: NY stores opaque act keys
(`N.Y. GBS Law`, not `N.Y. Gen. Bus. Law`) and those long names appear nowhere
in the data, so no abbreviation table could ever be derived from it.

**The fix.** Resolve on the part of a citation that is unambiguous — the section
number — scoped by the state prefix the citation itself announces, and accept
ONLY when exactly one provision matches. NY has fourteen § 340s; that citation
now resolves to nothing rather than to a guess.

**Note for next time.** When a lookup against our own corpus fails, query the
corpus for what it actually stores BEFORE theorising about the caller. Three
prompt iterations cost more than one `select citation_norm` would have. This is
the same shape as the earlier "conversion not retrieval" misdiagnosis: both times
the wrong layer was blamed because the stored bytes were never read.

## A shared `document_type` made a load delete the corpus it sat beside (2026-09-01)

**What didn't work.** Treating `document_type` as a description rather than a
namespace. The scraped loader clears the whole `scrape-%` family for a
`(state, document_type)` pair before inserting, so two bodies of law sharing one
value means the second load deletes the first — and it prints
`loaded as scrape-<state>-<date>` exactly as it does on a clean run.

22 NYCRR went in as `regulation`, which 9 NYCRR already used. It deleted all 173
sections of the Rent Stabilization Code, loaded hours earlier, and reported
success. Nothing in the output said so.

**Worse: this was the SECOND time in one session.** The identical hazard had
been spotted an hour before, for the Rules of the City of New York against the
NYC Administrative Code, and guarded against with a distinct `municipal-rule`.
Then `regulation` was reached for anyway, because unlike `municipal-code` it was
an existing, innocuous-looking value rather than an obvious collision.

**What worked instead.** A per-corpus registry field for `document_type` rather
than a literal at the point of emit, so a new corpus cannot inherit an old
one's namespace by looking reasonable. 22 NYCRR is now `court-rule`, which is
also the more honest label.

**Note for next time.** Verify a load by counting the OTHER document_types for
that state, not the one you just wrote. Your own count being right proves
nothing about what your DELETE took with it — the deletion is upstream of the
insert and leaves no trace in the success line. One query settles it:
`select document_type, count(*) from open_us_law_sections where state='ny' group by 1`.
Recorded in full at docs/open-us-law-scraped-load.md §4a.

## Loading a corpus without embedding it (2026-09-01)

**What didn't work.** Treating "the rows are in Postgres" as done. Search fuses
four passes and one of them is semantic, served from a SEPARATE pgvector
database that the loader never touches. 16,964 New York rows — the Rent
Stabilization Code, the NYC Administrative Code, RCNY, the court rules, the DHCR
guidance — sat in the corpus answering only to lexical search, while the 40,102
older statutes answered to both.

**How it hid.** Locally `VECTOR_DATABASE_URL` is unset, so the semantic pass
returns `[]` for EVERYTHING and the deficit is invisible — every corpus looks
equally served. The gap only exists in production, which is the one place it
matters. The symptom that surfaced instead was irrelevant lexical matches
(taxicab-medallion leasing rules for a landlord-tenant question), which reads as
ranking noise rather than as a missing index.

**Note for next time.** `section_embeddings` selects on an exact
`snapshot_version`, so it is one embedding pass per version. Check coverage with
`select count(*) from section_embeddings where state='ny'` against the row count
in `open_us_law_sections` — they should match, and a shortfall is exactly the
number of rows that are semantically invisible.

## A run died on one dropped connection, with no retry anywhere (2026-09-01)

**What didn't work.** Assuming the model layer had retries because the provider
scrapers do. It did not. `callModel` made exactly one `fetch` per call, so a
single transient network fault anywhere in a run ended the run — and a run makes
six or seven model calls (alignment, web scout, synthesis, verification,
citation extraction, embedding). Measured: a New York housing matter died on a
bare `fetch failed` after ~5 minutes of alignment and retrieval, having already
spent CourtListener calls out of a 300/day allowance. The system degraded
honestly — it invented nothing and said `provider_failure`, retryable — but the
only remedy offered was "try again shortly", which means paying that cost twice.

**What worked instead.** Bounded retry inside `callModel`, so every caller
benefits without knowing: three attempts, exponential backoff with full jitter
(several calls run concurrently, and a fixed delay brings them back in step to
collide again).

**The trap on the other side, nearly walked into the same day.** Hours earlier
the OpenAI balance hit zero and every call returned 429. A retry that reads 429
as "provider busy, back off" would have waited politely against an account that
could not recover without a human adding money — turning an instant, legible
billing error into a hang nobody could explain. So the classifier reads the
BODY, not the status: `insufficient_quota` / "no credits" is never retried,
matching what `problemFromError` already did. 401, 403 and 400 are not retried
either — a bad credential is bad on the third attempt too.

**Note for next time.** Proving the classifier is not proving the loop. The
invariants drive the real `callModel` with a stubbed transport: two dropped
connections absorbed, a persistent outage stopping at the limit with the real
cause, a billing 429 returning on attempt ONE, and a 400 sent once.


## A permanently red check is not a check

**What didn't work.** Landing the admin deploy workflow and reading "the run
failed" as "the deploy is not wired up yet". Both were true, but only by
coincidence: `npm audit --audit-level=high` had been failing on every admin
commit since 6f63069 over a transitive `nanoid@3.3.17` advisory
(GHSA-2v37-7h3g-55p8). CI was red before the deploy workflow existed, so the
signal that should have said "your new pipeline is broken" said nothing new.

**What worked instead.** Read which JOB failed, not which RUN:

```bash
gh run list --repo <owner>/<repo> --limit 5   --json databaseId,name,status,conclusion,headSha
gh run view <id> --repo <owner>/<repo> --log-failed
```

Two separate workflows, two separate causes, two separate fixes: the missing
secret, and a one-line lockfile bump to 3.3.18.

**Note for next time.** Before trusting a red or green run, check the previous
commit's run for the same workflow. A check that has been failing since before
your change tells you nothing about your change, and — worse — it trains
everyone to ignore the one time it means something. Fix the stale failure
first, then read the signal.


## Backslashes do not survive a Python heredoc — fourth occurrence

**What didn't work.** Editing a YAML workflow with `python - <<'PY'` and
`re.subn`. A quoted heredoc is supposed to pass its body through untouched, so
`"\\1"` should reach Python as a two-character backreference. It did not: one
backslash was eaten somewhere in the chain, Python saw `"\1"`, and that is the
single byte `0x01`. The replacement silently wrote control characters into the
file:

```
'        with:\x01          # Nothing after this needs the GitHub token...'
'\x01\x02\x01-o StrictHostKeyChecking=yes \\'
```

`git diff` showed nothing unusual and the file looked correct in a terminal.
Only `js-yaml` caught it: *the stream contains non-printable characters (23:25)*.

This is the same failure as the `\b` that became a literal backspace in a
Python heredoc while writing an ingest script, and it has now happened four
times in this repo. The lesson evidently does not stick when written as "be
careful with `\b`", so here it is as a rule:

**Never write a backslash through a heredoc. Use the Write tool for any file
containing one** — regex backreferences, `\n` in a `printf`, shell line
continuations, Windows paths, `\b` in a pattern.

**What worked instead.** `git checkout --` the mangled file, then rewrite it
whole with the Write tool, whose content does not pass through a shell.

**And the check that nearly lied.** The first verification was:

```bash
if LC_ALL=C grep -qP '[\x00-\x08...]' "$f"; then echo FAIL; else echo clean; fi
```

It printed `clean`. It had actually printed
`grep: -P supports only unibyte and UTF-8 locales` and exited non-zero, so the
`else` branch fired. A test whose failure path and pass path produce the same
word is not a test. The real check counts the bytes and prints the number:

```bash
python -c "b=open(f,'rb').read(); print(sum(1 for x in b if x<9 or 11<=x<=12 or 14<=x<=31))"
```

Zero is a result. `clean` was an assumption wearing a result's clothes.


## I deleted 21 scripts by rebuilding a container I had called empty

**What didn't work.** Rebuilding `getech-authority-store` on the current worker
image without first inventorying what was inside it. Its `/app` held 21 ad-hoc
`.mjs` scripts that were in **neither** the old image nor the new one: they had
been copied into the running container by hand, so they lived only in its
writable layer. `docker rm` on the replaced container is where they ended.
Only five of the names were ever observed; of those, `chx.mjs` survived at
`/root/chx.mjs`, `build-eval-set.mjs` was in the repo, and `apply009.mjs`,
`bakeoff.mjs` and `crosscheck.mjs` are gone. The other sixteen were never
listed, so what was lost cannot be fully stated.

**How the mistake was set up, which is the more useful part.** Three readings
of the same container, each confidently wrong:

1. `sleep infinity`, no ports, no logs → reported as "does nothing".
2. `docker top` showed one process with `TIME 00:00:00` since 6 August →
   reported as "zero seconds of CPU in 27 days", offered as evidence. That
   number is PID 1's CPU time. Work arrives here by `docker exec`, which
   spawns separate processes that exit and never accumulate against PID 1. The
   measurement could not have detected the thing it was being used to rule out.
3. Only a `grep` of the repo settled it: `docs/authority-corpus-archive.md`
   says "Ingests run here now", and seven scripts name the container directly.

Having been wrong twice in the same conversation about this exact container, the
correct next move was to snapshot it before touching it. Instead it got
rebuilt.

**What worked instead.** Three changes, all in `ops/getech-deploy-common.sh`:

- Before the old container is destroyed, everything loose in its `/app`
  (`*.mjs *.sh *.py`) is tarred to
  `/var/lib/getech-authority/sidecar-backups/`. On the corpus disk, not in a
  container.
- After the new container is up, the repo's `scripts/` is copied into `/app`,
  so the documented `docker exec <sidecar> node /app/<script>` pattern runs
  code that came from git. `Dockerfile.worker` does not ship `scripts/`, which
  is precisely why a hand-populated container had become the only copy.
- The refresh now runs on every legal release, so the sidecar cannot drift
  three weeks behind the worker again.

**Note for next time.** Two rules, and the second is the one that was missing.

*A container's writable layer is not storage.* Anything that matters belongs in
the image, in the repo, or on a mounted disk. If the only copy of something is
inside a running container, it is already lost, just not yet.

*Before any destructive act, list what is there and save it — and treat being
wrong about a thing as a reason to slow down on it, not a reason to feel
finished with it.* An inventory would have cost one `docker exec ls` and would
have turned this from data loss into a copy.

