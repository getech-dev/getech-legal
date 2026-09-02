# US state authority corpus — archive and the move to one uniform source

Written 6 August 2026, while two backfills were still running. Numbers below are
point-in-time and say so.

This document exists because the state-law corpus was built by 55 bespoke
ingesters against 20 jurisdictions, a large part of that work lived only inside a
container, and the decision now on the table is whether to keep going that way or
rebuild uniformly from an open snapshot. It records what was built, where the
copy of it is, and what the uniform approach actually is.

## 1. Where the infrastructure is

There are two Coolify installations and only one of them is ours.

| | |
|---|---|
| Legal stack | InterServer VPS `vps3535038.trouble-free.net` · `161.129.65.119` |
| SSH key | `~/.ssh/id_ed25519_getech_dev` (the other keys are refused) |
| Coolify | 4.1.2, private registry on `:5000` |
| Apps | `getech-legal-web`, `getech-legal-worker`, `getech-admin-web`, `getech-admin-monitor` |
| Worker container | `870c9295cbd4` — every ingest script runs here |
| Postgres | 17.10, container `8847643fc6d1`, database `getech_legal`, user `legal_app`, **83 MB** |
| Object store | Cloudflare R2, bucket `transcriptions`, prefix `getech-legal/authority-index/us-state/` |
| Disk | 156 GB, 20% used |

`coolify.aa.ag` (`83.228.220.166`) is a **different** box — OJ, sprks, stealth,
argus. Nothing legal runs there. Anyone starting from `known_hosts` will land on
the wrong machine first; this is the note that saves them the hour.

The `DATABASE_URL` in local `.env.local` points at **Neon**, which is the
marketing site (`founder_conversations`, `getech_leadmagnet`). It has no
`authority_sources` table. The corpus database is only reachable from the VPS.

## 2. What was built

At 09:45 UTC on 6 August 2026:

- **R2: 68,625 objects · 21.96 GB · 54 source prefixes**
- **Postgres: 67,462 rows in `authority_raw_objects`, 55 registered sources, 20 of 51 target jurisdictions**

Coverage against the six in-scope categories:

| Jurisdiction | Const/Statutes | Regs | Court rules | Session/Register | Exec orders | AG opinions |
|---|---|---|---|---|---|---|
| us-de | 32 | 1159 | 119 | 5773 | 25 | 866 |
| us-wa | 104 | 456 | 1244 | 1334 | 536 | 821 |
| us-wi | 470 | 874 | 34 | 247 | 1869 | – |
| us-ny | 137 | – | 114 | 200 | 230 | – |
| us-md | 7135 | 6775 | – | – | 182 | – |
| us-tx | 31 | – | 19 | – | – | 10584 |
| us-ia | 1870 | 1815 | – | – | – | – |
| us-ak | 855 | 892 | – | – | – | – |
| us-mn | 1134 | 832 | – | – | – | – |
| us-az | 1 | – | – | – | 49 | 148 |
| us-va | 76 | 24 | – | – | – | – |
| us-ri 2761 · us-sc 1304 · us-nv 835 · us-or 646 · us-fl 638 (+240 session) · us-nc 396 · us-wy 44 | | | | | | |
| us-oh, us-wv | 0 (registered, empty) | | | | | |

**All six categories: us-de and us-wa only.**

Three facts that matter more than the totals:

1. **Nothing reads this corpus.** `authority_raw_objects` appears in exactly two
   files in the repository, both migrations. There is no extractor, no text
   index, no retrieval provider. A state-law question is still answered by the
   Vaquill commercial API in `packages/research/src/providers/vaquill.ts`. The
   21.96 GB contributes nothing to a single answer today.
2. **Granularity is inconsistent and mostly not section-level.** `us-tx-code` is
   31 objects for 149 MB — whole codes as single files. `us-md-statutes` is
   11,454 objects for 0.72 GB. Making these section-addressable means a parser
   per publisher, which is the same per-state work all over again.
3. **Storage and database disagree.** R2 held ~400–1,100 more objects than the
   database had rows at every point we measured. Some is live-write skew; some is
   orphans from the failed and duplicate runs `delete-duplicate-artifacts.mjs`
   was written for. Parity has never been clean across all sources at once.

## 3. Live at the time of archiving

Not stopped, deliberately:

```
us-tx-ag-opinions    since 01:20   target 18,837 items   ~11,754 done
us-de-session-laws   since 05:17   target 23,987 items   ~6,187 done
us-md-statutes / us-md-comar   promote-staging since 08:31, /staging holds 3.3 GB
```

Both run at `CONCURRENCY=1`, `REQUEST_DELAY_MS=900`, under `supervise-ingest.sh`,
which restarts them only when they are genuinely dead — the guard added after the
7× crash-loop against a rate-limited AG server. Any archive taken now is a
snapshot of a moving corpus; the puller is resumable so a top-up run reconciles
it.

## 4. The archive

`C:\Users\Ife\Desktop\getech-legal-archive\`

| Path | What it is |
|---|---|
| `db/authority-tables.sql` | 43 MB `pg_dump` of `authority_sources`, `authority_raw_objects`, `authority_crawl_runs`, `authority_crawl_failures` |
| `scripts-vps/` | **67 files pulled out of the worker container** |
| `manifests/r2-objects.csv` | every R2 key with size, ETag and last-modified — 67,093 rows at capture |
| `manifests/r2-summary.json` | per-source object counts and bytes |
| `manifests/coolify-apps.txt` | app names, UUIDs, FQDNs, branches |
| `manifests/coolify-env-keys.txt` | 59 environment variable **names** — no values |
| `vps-tmp/vps-tmp-worklog.tar.gz` | 242 files from `/tmp`: crawl manifests (`tx-ag-items.json`, `md_comar_index.json`, `md_sections.json`), sitemaps, ingest logs, the `env-*` job definitions |
| `r2/` | a partial copy of the corpus (~2 GB), stopped once the VPS became the destination |
| `metadata-2026-08-06.zip` | 16 MB — everything above except `r2/` |
| `_tools/pull-r2.mjs` | the resumable puller; re-run it if a second offsite copy is ever wanted |

The PC holds the metadata in full and the corpus in part. It is a backstop, not
the corpus: the corpus lives on the VPS (§6).

**40 of the 67 worker scripts do not exist in git.** Including
`promote-staging.mjs`, `verify-promotion.mjs`, `verify-r2.mjs`,
`ingest-wisconsin-acts.mjs`, `ingest-wisconsin-court-rules.mjs`,
`ingest-wisconsin-regulations.mjs`, and the whole `reconcile-*.mjs` family. Until
this archive they existed in exactly one place: a container filesystem. That is
the single most fragile thing this exercise found.

No secrets are in the archive. `coolify-env-keys.txt` is names only, and the
`/tmp` `env-*` files carry job parameters (`SOURCE_ID`, `REQUEST_DELAY_MS`,
`ADAPTER`), not credentials.

## 5. The uniform approach

`vaquill/open-us-law` — the open snapshot behind the commercial API.

| | |
|---|---|
| Content | 1,983,394 state statute sections + 54,853 USC + 7,762 constitution sections |
| Jurisdictions | 52 (50 states + DC + PR) |
| Granularity | one row per section, with `citation`, `act_status`, `source_url`, `text` |
| Size | 109 parquet files, 1.19 GB total |
| Snapshot | v2026.07, dated 2026-07-21, refreshed quarterly |
| Licence | text public domain (government edicts) · compilation CC BY 4.0 · scrapers Apache-2.0 |
| Mirror | `https://oss-data-us.vaquill.ai/` with a per-file SHA256 manifest at `/index.json` |

### It does not have to be downloaded

Verified 6 August 2026 against the mirror:

```
GET https://oss-data-us.vaquill.ai/v2026.07/us_tx_statutes.parquet   Range: bytes=0-99
HTTP/1.1 206 Partial Content
Accept-Ranges: bytes
Content-Range: bytes 0-99/39943258
```

Range requests are supported, so Parquet can be queried in place — DuckDB reads
the footer, works out which row groups it needs, and fetches only those. Texas
statutes are a 39.9 MB file; a citation lookup touches a fraction of it.

That is the right tool for **evaluation** — comparing recall against the current
API, checking a state's coverage, deciding whether this is good enough — without
committing to any storage. It is the wrong tool for **serving**: it puts a
third party's bucket in the request path of a lawyer's answer, which is the same
objection already recorded against taking federal law from a reseller instead of
from govinfo. Query it to decide; hold a local copy to serve.

### The refresh does not have to be waited for

Every scraper is Apache-2.0 at `github.com/Vaquill-AI/open-us-law`: Python, one
module per state, run as
`OUT_DIR=./data python -m src.scrapers.us.states.<state>.statutes.scrape<STATE>`,
emitting normalised JSONL. So the quarterly cadence is their publication
schedule, not our ceiling — any jurisdiction can be re-scraped from its official
source on demand, and the result checked against the published snapshot.

That is what makes this *uniform* rather than just *bigger*: one scraper family,
one output schema, 52 jurisdictions, versus 55 hand-written ingesters covering
20. The repository also carries state regulation and court-rule scrapers with
selective coverage, which the published dataset does not include — worth
inspecting before assuming regulations must stay on the commercial API.

### What it still does not give us

- **No regulations, no court rules in the published data.** Two of the four
  corpora `vaquill.ts` requests, and categories 2 and 3 of the six. Our own
  corpus has regulations for eight states (AK, DE, IA, MD, MN, VA, WA, WI).
- **No executive orders, no AG opinions, no session laws or registers.**
  Categories 4, 5 and 6 are entirely ours — including the two largest holdings we
  have, `us-wa-register` (8.87 GB) and `us-tx-ag-opinions` (3.69 GB).
- **No semantic retrieval on the current database.** `postgres:17-alpine` has
  `pg_trgm` available and no `pgvector`. A local corpus gives lexical search
  only unless the image changes.
- **A snapshot is not a live feed.** Their own README says so. Statutes are
  amended continuously; `act_status` marks repeal at snapshot time, not today.

## 6. Where the corpus lives now: VPS disk, not R2

**Decided 6 August 2026 (Ife).** The corpus keeps growing in the background while
the product runs on the open snapshot — so it should grow somewhere that is not
billed per byte. R2 is emptied; the VPS disk becomes the store.

```
host      /var/lib/getech-authority/<object_key>
container getech-authority-store:/authority-store/<object_key>
```

`<object_key>` is unchanged — still
`getech-legal/authority-index/us-state/<source>/<stable-id>/<revision>.<ext>`.
That is the point of the design: the key was always a relative path, so every
row in `authority_raw_objects` still resolves after the move without a single
database rewrite. Only the thing it is relative to changed.

### How it is wired

- **`getech-authority-store`** — a sidecar container from the same worker image
  (`getech-legal-worker:d84e1c7-worker`), on the `coolify` network, with
  `/var/lib/getech-authority` bind-mounted at `/authority-store` and
  `AUTHORITY_FS_ROOT=/authority-store` in its environment. Ingests run here now.
- **The Coolify worker (`870c9295cbd4`) was never redeployed.** It has no
  mounts, so everything written inside it — including `/staging` and the 40
  scripts that are not in git — would be lost on a rebuild. A sidecar was
  cheaper than that risk and left the running app alone.
- **`scripts/ingest-authority-manifest.mjs`** gained a filesystem backend:
  `AUTHORITY_FS_ROOT` set writes to disk, unset writes to R2. Both paths compute
  the same key and verify the same byte length after writing.
- **`scripts/mirror-r2-to-disk.mjs`** copied the corpus down, resumably, and
  verifies each object's size before counting it. It deletes nothing.
- **`scripts/switch-crawls-to-disk.sh`** stops the supervisors, stops the
  ingests, repoints `WORKER` and adds `AUTHORITY_FS_ROOT` to the job env files,
  and restarts. The ingester resumes from the database, so the interruption
  costs a manifest re-read, not a re-download.

### One thing the move gives up

R2 carried `sha256` and `source` as object metadata beside every artifact. A
filesystem has no equivalent, and sidecar files would double the object count
for data `authority_raw_objects.sha256` already holds. So the integrity check on
disk is byte length, and the digest lives only in the database. If the database
is ever lost, the corpus becomes unverifiable — which is an argument for backing
up `authority-tables.sql` on the same cadence as the corpus, not for inventing
sidecar files.

### Ordering rule, learned the hard way

`mirror-r2-to-disk.mjs` must COMPLETE before `switch-crawls-to-disk.sh` runs.
The ingester's resume path verifies every already-recorded artifact against the
store before skipping it; switch first and each one reads as missing, trips
`MAX_FAILURE_RATIO`, and kills a run that was fine.

## 7. The snapshot: R2 for the product, disk for the background

The two corpora swapped places, deliberately.

| | Where | Size | Read by |
|---|---|---|---|
| Open US Law snapshot | **R2** `getech-legal/open-us-law/v2026.07/` + disk | 1.19 GB, 106 files | the product (once loaded) |
| Our crawl corpus | **VPS disk** `/var/lib/getech-authority/` | 22.6 GB, 75k objects | nothing yet |

The snapshot is small and serves lawyers, so it earns paid object storage. The
crawl corpus is twenty times larger, is read by nothing, and grows daily — so it
sits on disk. Cost follows use, not size.

Every file was verified on arrival against the publisher's SHA256 manifest, and
a file that failed was discarded rather than stored. One did:
`SHA256SUMS.json` does not hash to the digest `index.json` records for it. Its
105 data digests agree with `index.json` exactly, so this is the publisher
regenerating one metadata file after the other recorded its hash — not a data
problem. Worth re-checking on the next snapshot; if it recurs, tell them.

### Scrapers and the monthly refresh

- `/opt/open-us-law` — the Apache-2.0 scrapers at `c7270a8` (5 Aug 2026).
  14 state regulation ingesters, 6 court-rule ingesters, 12 federal scripts,
  41 state statute scrapers plus ~20 bulk ingesters.
- Archived to `/var/lib/getech-authority/open-us-law/open-us-law-scrapers-c7270a8.tar.gz`
  so the toolchain and the data it produced stay recoverable together.
- `cron: 0 4 1 * *` → `/root/refresh-open-us-law.sh`, which pulls the repo and
  re-runs the fetch. Snapshots are quarterly, so most months the fetch is a
  re-verification of what is already on disk. That is the point: a monthly
  integrity check costs minutes and catches bit-rot before a citation does.
- A new snapshot version lands in its **own directory**. Nothing that serves the
  product is repointed automatically; promotion is a separate, deliberate act.

### What the scrapers add that the snapshot does not

Categories 2 and 3 — state regulations for CO, ID, IL, KS, KY, MD, ME, MN, NM,
OH, SC, VA, WA, WI, and court rules for FL, MN, NJ, NV, TX plus a multi-state
ingester. Nothing upstream touches categories 4, 5 or 6: session laws,
registers, state executive orders and AG opinions remain ours alone, which is
what the background crawl is for.

`coverage.yml` in that repo is worth reading before any further discovery work.
It names a concrete `bulk_source` per jurisdiction, and it answers three of our
open blockers directly: Ohio is `codes.ohio.gov` behind a US-only geo-block (we
are US-hosted, so not a blocker for us), West Virginia needs realistic headers
or a bot UA gets 403, and New York's section-thinness is fixed by
OpenLegislation `?full=true`. Texas is listed as FTP — the FTP does answer, but
`/pub/<code>/html/` holds zips dated 2006–2007, so it is reachable and useless.
Amend the MEMORY.md entry that records it as timing out.

## 8. Still open

- The 40 container-only scripts are archived but **not yet committed to git**.
  Until they are, one `docker rm` still loses them.
- `PROVIDER_LICENCES.vaquill` is still `computationalUse: "unreviewed"`. A CC BY
  4.0 entry is needed for the snapshot; the commercial terms are owed a read
  either way.
- `/staging` (3.3 GB) sits in the worker's writable layer with no mount behind
  it. It survives a restart, not a redeploy.
- Nothing reads the corpus yet. That does not change until an extractor and an
  index exist — which is a separate piece of work from the snapshot the product
  is about to run on.

## The sidecar is rebuilt on every legal release (2026-09-02)

`getech-authority-store` used to be created once and never touched. It was
still running the worker image from `d84e1c7`, three weeks behind main, so
`docker exec getech-authority-store node /app/<script>` ran three-week-old
code against the live corpus.

`ops/getech-deploy-common.sh` now rebuilds it at the end of every legal deploy,
on the worker image just built and verified. Its environment is copied from the
container being replaced, so no credential is written down in this repository,
and `SOURCE_COMMIT` is updated to the commit being deployed.

Two things changed about what lives in `/app`:

- **The repo's `scripts/` is copied in on every rebuild.** `Dockerfile.worker`
  does not ship `scripts/`, so anything kept in `/app` used to exist only in
  the container. It is now whatever is in git at the deployed commit.
- **Loose files are archived first.** Whatever `*.mjs *.sh *.py` is sitting in
  `/app` is tarred to `/var/lib/getech-authority/sidecar-backups/` before the
  old container is removed.

That second point is there because the first rebuild destroyed 21 hand-copied
scripts that existed nowhere else. See `ERRORS.md`.

**So: do not keep the only copy of anything in this container.** Put it in
`scripts/` and it will be there after every release. Anything else is one
deploy away from gone, and the tar is a safety net, not a home.
