# Overnight run report — 2026-08-06

**Branch:** `claude/state-source-research-fl-il-pa` · **Window:** ~01:35–03:10 UTC
**Rule applied throughout:** a number is only reported here if it was read back from Postgres after promotion. The runner's own success messages are not evidence.

---

## 1. Headline

| | |
|---|---|
| Sources now in production | **13** |
| Artifacts in corpus | **8,873** |
| Bytes in corpus | **~1.27 GB** |
| Sources left sitting in staging | **0** (mine) |
| Sources where staged count ≠ corpus count | **0** |
| Publisher blocks hit | **0** — no 403, no 429, no CAPTCHA, no circuit breaker on any host |

P1, P2 and P3 are complete. P4 delivered **2** new sources against a budget of 4; I stopped early and section 6 explains why.

---

## 2. Per-source: staged vs in corpus

Every row was verified with `count(*)`, `count(distinct stable_id)` and `count(distinct sha256)` against `authority_raw_objects`. **A4 = OK** means `rows == distinct stable_id == distinct sha256`, i.e. no collision was silently swallowed.

| Source | Staged | In corpus | MB | Adapter | A4 | Phase |
|---|---:|---:|---:|---|---|---|
| `us-az-ag-opinions` | 148 | **148** | 11.2 | archetype-runner | OK | P1 |
| `us-fl-session-laws` | 240 | **240** | 17.5 | archetype-runner | OK | P1 |
| `us-nv-nrs` | 835 | **835** | 123.0 | archetype-runner | OK | P1 |
| `us-ny-executive-orders` | 60 | **60** | 3.1 | archetype-runner | OK | P1 |
| `us-ny-session-laws` | 200 | **200** | 7.0 | archetype-runner | OK | P1 |
| `us-or-ors` | 646 | **646** | 146.6 | archetype-runner | OK | P1 |
| `us-ri-statutes` | 2761 | **2761** | 12.5 | archetype-runner | OK | P1 |
| `us-sc-code` | 1304 | **1304** | 84.2 | archetype-runner | OK | P1 |
| `us-tx-court-rules` | 19 | **19** | 9.4 | official-manifest-downloads | OK | P1 |
| `us-ny-court-rules` | 114 | **114** | 21.8 | archetype-runner | OK | P2 |
| `us-az-executive-orders` | 49 | **49** | 5.9 | archetype-runner | OK | P3 |
| `us-fl-statutes` | 638 | **638** | 129.8 | archetype-runner | OK | P4 |
| `us-wi-executive-orders` | 1859 | **1859** | 701.7 | archetype-runner | OK | P4 |

`us-sc-code` entered the night at **32 of 1304** rows and is now whole; section 4 explains what had truncated it.

---

## 3. What is **NOT** complete — read this before quoting any coverage

Being in production is not the same as being complete. These are the honest gaps.

### 3a. Two "COMPLETE" labels that contradict themselves ⚠️

`us-ri-statutes` (2761) and `us-sc-code` (1304) each carry a run summary that says **both**:

```
"completeness":"COMPLETE-vs-publisher-index"   "inventory_source":"enumeration"
```

Those cannot both be true. Index-grade completeness means every id the publisher listed resolved; enumeration means no publisher list was ever consulted and a 404 was the stop condition. The summaries were written at 00:26–00:27 by a runner build whose completeness gate disagreed with its own inventory-source label — the gate was corrected later that night, but **the stored labels were not**.

**Treat both as `UNVERIFIED-no-index`, not complete.** This is checklist E3 (a tool misreporting its own confidence) and it is the single most likely thing in this corpus to be quoted as fact and be wrong. Both need an index-derived re-run to earn a completeness claim.

### 3b. Completeness genuinely unverified (enumeration mode, no publisher index)

| Source | Artifacts | Recorded completeness |
|---|---:|---|
| `us-or-ors` | 646 | `UNVERIFIED-no-index` |
| `us-fl-session-laws` | 240 | `UNVERIFIED-no-index` |
| `us-ny-session-laws` | 200 | `UNVERIFIED-no-index` |

The artifacts are real law — each passed a content assertion and each source passed a trap test. What is unsupported is the claim that **all** of it was captured. An early wrong-convention 404 could have truncated a partition silently.

`us-nv-nrs` (835) ran index-derived but its summary predates the `completeness` field, so it has no recorded verdict. Its inventory source is `index` and anomalies were 0, which is good evidence, but the label is absent rather than earned.

### 3c. Coverage that is narrower than the source name suggests

- **`us-az-executive-orders` — sitting administration only.** azgovernor.gov publishes the Hobbs administration's orders (2023 EO 1–27, 2024 EO 01–05, 2025 EO 01–15, 2026 EO 01–02). Ducey, Brewer and earlier governors are **not** published there. This must never surface as "there are no Arizona executive orders" for earlier years (checklist D3).
- **`us-fl-statutes` — current edition only.** The 2025 edition that Online Sunshine serves by default. Archived editions back to 1997 exist behind a `StatuteYear` selector and were not captured. Not a historical series.
- **`us-wi-executive-orders` — this one *is* the full series**, 1965–2026 across 10 governor eras.

### 3d. Provenance defect not caused by this session

`us-tx-court-rules` carries `automation_status = 'cleared'`, self-certified by the `official-manifest-downloads` adapter that ingested it. That is checklist **D2**: the code that fetches certified that it was allowed to. Every source I promoted is `candidate`. I did not change the TX row — it belongs to another session — but it should not stay `cleared`.

---

## 4. What failed, and what the failure was hiding

### 4a. An in-flight `docker cp` silently truncated a promotion

`us-sc-code` sat at **32 of 1304** rows and `us-tx-court-rules` at **0**. Cause: a promotion ran while `docker cp` was still copying, so the promoter walked a half-written tree, `readdir` hit a path that had not landed, and the exception killed the whole batch — taking down every source queued behind it. **Postgres recorded no error.**

Fixed three ways: a preflight that proves container file count equals host file count before promoting; `--only=<id>` so sources are promoted one at a time; and a per-source catch that marks that run `failed` and continues instead of aborting the queue.

### 4b. Arizona executive orders — three independent faults, zero output

The prior config could not run at all. Each of these alone would have produced a wrong result:

1. `trap_test.real` pointed at the **HTML index page** while `content_assertion` demanded `%PDF` magic. The trap failed before any fetch: `magic mismatch (got "<!DOCTYP")`. That is the "background run produced no output".
2. The extract regex looked for `href="*.pdf"`. The index carries **no** `.pdf` hrefs at all — PDFs are reachable only as tokenised `/file/{id}/download?token=…` URLs, which are not stable identifiers.
3. `url_template: "{n}"` assumed a numeric sequence. The real slugs are irregular: `1-0`, `2`, `3-2`, `4`…`9`, `executive-order-2023-10`, then `2023-11`…`2026-02`. A numeric template is **structurally incapable** of reaching them (checklist A2).

Rebuilt against the canonical HTML order pages, which carry the full operative text. **49/49, 0 anomalies, 0 collisions, 0 throttles, 0.102 req/s against a published `Crawl-delay: 10`.**

The assertion needed care: the site nav prints the words "Executive Order" on **every** page including 404s, so the bare phrase would have passed the trap. The marker is `<title>Executive Order` (real 1, fake 0), validated offline against captured bytes before the run started.

### 4c. Wisconsin EOs were never JS-rendered — the query shape was wrong

The era and year pages were believed JS-rendered, so the source was left unbuilt. They are fully server-rendered. The order links are **HTML-entity-escaped inside an attribute value**:

```
&lt;a href=&quot;/document/executiveorders/2019/1.pdf&quot;
```

A grep for `href="` matched **zero** order links on a page containing **300** of them, and the natural reading of that is client-side rendering. Checklist **E1** — the query shape could not see the answer, the same class as the Texas AG inventory living in `<option>` labels. Matching the URL path, which is not escaped, sees all 1859.

### 4d. Florida statutes were never blocked — the earlier test was from the wrong egress

`florida.md` recorded `leg.state.fl.us` as unreachable (`curl` code 000, `ECONNREFUSED 207.126.30.18:443`) from the research machine and from WebFetch, and the state was marked NEEDS-CONFIRMATION on that basis. **From the production VPS egress it returns HTTP 200.** Checklist **C2** in reverse: the verdict was an egress artefact, not a publisher position.

And the trap that mattered: a fabricated chapter (`0000-0099/9999/9999.html`) returns **HTTP 200 with 15,407 bytes**, not a 404. The body reads "The statute you have selected cannot be found." A status-code check *or* a bytes-differ check would have ingested invented chapters as Florida law (B1/B2). The assertion is semantic, and `min_bytes` is deliberately set **below** the error page so genuinely short chapters are not dropped — the marker discriminates, not the size.

The 377 reported "gaps" are the publisher's own non-contiguous chapter numbering, with `anomalies: 0`. Informational, not missing documents.

### 4e. A single connect timeout killed a 1859-document run

Wisconsin died at ~1000 of 1859 on one `UND_ERR_CONNECT_TIMEOUT`. No 403, no 429 — nothing the host actually said. An unhandled transport error ended the run and the only way forward was to re-pull 1000 PDFs.

Fixed in the runner: transport failures are retried with backoff and, if still failing, become `status 0`, which index mode already reports as an **anomaly** — never as "the document is not there". Added `--resume` so an id whose staging directory already holds a file is counted and not re-fetched, with `fetched_this_run` and `resumed_from_staging` reported separately so `artifacts` is never misread as requests made.

**Honest note:** the fix landed *after* the Wisconsin re-run had already started, so Wisconsin was in fact crawled about 1.6× (≈1264 documents fetched, discarded, then 1859 fetched again). That is wasted load on the publisher. It took 0 throttles, but it should not have happened.

---

## 5. Rate discipline

| Host | Published `Crawl-delay` | Configured | Measured | Throttles |
|---|---|---|---|---|
| `azgovernor.gov` | **10 s** | 10,000 ms, conc 1 | 0.102 req/s | 0 |
| `www.leg.state.fl.us` | none published | 3,000 ms, conc 1 | 0.334 req/s | 0 |
| `docs.legis.wisconsin.gov` | none published | 1,000 ms, conc 2 | **1.91 req/s** | 0 |

Full robots files were read for all three, all wildcard groups resolved, target paths checked (C3/C4). No published `Crawl-delay` was exceeded anywhere.

**One correction made, and it matters.** The Wisconsin config originally said concurrency 2 would still yield "~1 req/s because pacing is per-host". **That was wrong** — the run measured 1.91 req/s. `min_interval_ms` gates each concurrency slot rather than serialising the host. The config is now concurrency 1 and the note records the measured value. Nothing was harmed (0 throttles, no published delay to breach), but a rate claim that does not match measured behaviour must not sit in the repo unchallenged.

---

## 6. A second session was running the same queue — this is the most important operational finding

Another Claude session was working **the same VPS, the same repo worktree and the same branch**, using the same root key. Evidence:

- It committed to this branch between my commits (`03bab9f`, `3a43b42`, `7a8e39a`, `bb5f713`).
- At 01:39 it ingested `us-tx-court-rules` under adapter `official-manifest-downloads` with stable_ids `rule/<slug>`. Two minutes later my promoter wrote **the same 19 PDFs** under `media/<id>/<file>.pdf`. Identical sha256, different `stable_id`, so the `(source_id, stable_id, sha256)` unique index could not see the clash and the corpus briefly held **38 rows for 19 documents**. It has since been cleaned back to 19.
- It deleted staging directories out from under my running promotions three separate times (`us-nv-nrs`, `us-ri-statutes`, and mid-walk on `us-or-ors`, `us-wi-executive-orders`, `us-fl-statutes`).
- It re-launched my `us-fl-statutes` and `us-wi-executive-orders` configs as fresh containers while mine were mid-run, overwriting the run logs.

**No data was lost** — every affected source was verified at full row parity afterwards, which is exactly why the DB read-back rule exists. But two sessions crawling the same publishers with the same configs is duplicated load on public infrastructure, and the collision above is the kind that inflates coverage counts invisibly.

Mitigation added: the promoter now **refuses to promote a source owned by a different adapter**, and reports any sha256 filed under more than one `stable_id` as an anomaly.

**This is why I stopped at 2 of a possible 4 P4 sources.** Adding more concurrent crawls against shared staging would have increased publisher load and made attribution worse, and the brief says favour safety over speed. Two sessions should not share one staging directory and one branch.

---

## 7. Left in staging

Nothing of mine. Staging holds one directory, **`us-wy-statutes`**, being actively written by the other session's container at the time of writing. Wyoming was previously **refused by the trap test** — `wyoleg.gov/statutes/compress/title99.pdf`, a fabricated title, returns 200 `application/pdf` at 2,177,272 bytes — so whatever lands there needs that verdict re-checked before promotion. Not mine to promote.

---

## 8. Not attempted

Untouched by instruction: CA regulations, NY regulations, FL courts, PA Code & Bulletin, AZ regulations/register, TX session-law PDFs, Michigan. Nothing on this list was fetched or probed.

Ruled out during this session:
- **`eo.azgovernor.gov`** — checked as a possible second Arizona EO index (checklist A1). It is the **Office of Equal Opportunity**, not executive orders. Not a corpus root.
- **Florida "Statutes Download"** — offers `FLLawDL2025.zip`, a Windows installer bundle, not per-chapter artifacts. Rejected in favour of the chapter pages.

---

## 9. Recommended next actions, in priority order

1. **Re-run `us-ri-statutes` and `us-sc-code` with an index-derived inventory** and correct their stored completeness labels. Two sources currently claim COMPLETE on an enumerated inventory (§3a).
2. **Stop two sessions sharing one staging directory and one branch** (§6). Per-session staging roots would remove every collision seen tonight.
3. Reset `us-tx-court-rules.automation_status` from self-certified `cleared` to `candidate` (§3d).
4. Find publisher indexes for `us-or-ors`, `us-fl-session-laws`, `us-ny-session-laws` so their completeness can be earned rather than assumed (§3b).
5. Backfill `us-nv-nrs`'s missing completeness verdict — it ran index-derived with 0 anomalies and probably deserves one.
6. Cheap next targets on hosts already proven reachable and permissive: Florida constitution (`Mode=Constitution`, same host as the statutes now working) and the Wisconsin register (`/code/register/{year}`, same host and robots posture as the EOs, which turned out not to be JS-rendered either).
