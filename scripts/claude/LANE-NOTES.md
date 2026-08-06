# Lane notes / soft locks — read before starting a run

There is NO locking in run-to-prod.sh. On 2026-08-06 02:27 UTC two sessions
started `run-to-prod.sh us-wi-executive-orders` 17 seconds apart. Evidence: two
`trap_test` events in `/srv/getech-staging/_logs/us-wi-executive-orders.jsonl`
(02:27:20.221Z and 02:27:37.154Z). The combined request rate against
docs.legis.wisconsin.gov produced UND_ERR_CONNECT_TIMEOUT and one of the two
runs died at ~524 artifacts. **The publisher was crawled twice — an external
cost from internal disorder.**

Both runs also redirect stdout to the same `/var/log/getech-claude/<source>.log`
using `>`, so each holds its own file offset and they overwrite each other's
bytes. During a collision the `.log` is unreliable — trust
`/srv/getech-staging/_logs/<source>.jsonl`, which is opened in append mode, and
verify the corpus itself with `corpus-audit.mjs` against the database.

Two further hazards seen the same night:

- **A config was swapped mid-flight.** One session's config was overwritten by
  the other seconds before a run started, so the run executed someone else's
  config. That is how `us-wi-executive-orders` reached prod at 1859 objects
  under a `COMPLETE-vs-publisher-index` label while ten lettered orders
  (1969/12a, 1985/87b, …) were missing.
- **run-to-prod.sh was edited at 02:28:19 while a run was executing it.** Bash
  reads scripts incrementally by byte offset, so the tail was mangled:
  `line 82: ar: command not found`, `line 91: syntax error near unexpected
  token 'done'`, plus a duplicated success line. Never edit a script that is
  currently running.

## Before starting a source
1. `ps aux | grep archetype-runner` — if your source is already running, STOP.
2. Check the source jsonl for a recent `trap_test`; more than one means a
   concurrent run.
3. Append a claim line below.
4. Do not edit a config or a pipeline script while a run is using it.

## Verifying a corpus
`docker exec -w /app <worker> node corpus-audit.mjs [source-id ...]`
Asserts A4 (`distinct stable_id == count(*)`) and A4b (`distinct sha256 ==
count(*)`), scoped **per source**. It proves integrity, not coverage — a corpus
can pass it and still be missing documents.

## Claims
- 2026-08-06 02:22Z  us-fl-statutes          session B — DONE, 638 in prod
- 2026-08-06 02:27Z  us-wi-executive-orders  session A + B collided; one run died.
                     Re-run 03:07Z with corrected extract — **DONE, 1869 in prod**
- 2026-08-06 02:58Z  us-wy-statutes          session A — **DONE, 43 in prod**
- 2026-08-06 02:58Z  us-wy-constitution      session A — **DONE, 1 in prod**
- 2026-08-06 03:45Z  us-wi-register          session A — RESEARCHED, **NOT BUILT**.
                     Free to claim. Read docs/state-research/claude/wisconsin-register-findings.md
                     first: it is a two-level corpus and a one-pass build reports
                     COMPLETE while holding no filed instruments.
- unclaimed          us-fl-admin-code        robots cleared, META entry exists, no config
- unclaimed          us-wi-ag-opinions       index at /misc/oag, never fetched

Session A finished 2026-08-06 ~03:50Z. Staging empty, 42 sources audited, 0 failing.
