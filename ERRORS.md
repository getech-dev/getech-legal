# ERRORS.md — approaches that failed, and what worked instead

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
