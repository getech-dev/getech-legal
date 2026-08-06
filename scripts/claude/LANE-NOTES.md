# Lane notes / soft locks — read before starting a run

There is NO locking in run-to-prod.sh. On 2026-08-06 02:27 UTC two sessions
started `run-to-prod.sh us-wi-executive-orders` 17 seconds apart. Evidence: two
`trap_test` events in `/srv/getech-staging/_logs/us-wi-executive-orders.jsonl`
(02:27:20.221Z and 02:27:37.154Z). The combined request rate against
docs.legis.wisconsin.gov produced UND_ERR_CONNECT_TIMEOUT and one of the two
runs died at ~524 artifacts. The runner has NO retry, so a single transient
connect error kills an entire run.

Both runs also redirect stdout to the same `/var/log/getech-claude/<source>.log`
using `>`, so each holds its own file offset and they overwrite each other's
bytes. During a collision the `.log` is unreliable — trust
`/srv/getech-staging/_logs/<source>.jsonl`, which is opened in append mode.

A second, quieter hazard: run-to-prod.sh `rm -rf`s the source's staging tree
once it sees DB parity. If a second run is still fetching into that tree, the
promoter walks an unstable directory — the exact failure already recorded in
promote-staging.mjs's own comments.

## Before starting a source
1. `ps aux | grep archetype-runner` — if your source is already running, STOP.
2. Check the source jsonl for a recent `trap_test`; more than one means a
   concurrent run.
3. Append a claim line below.

## Claims
- 2026-08-06 02:22Z  us-fl-statutes          — session B, in flight
- 2026-08-06 02:27Z  us-wi-executive-orders  — session A + session B collided; one run died
- 2026-08-06 02:40Z  us-wi-register          — session A (research + build)
