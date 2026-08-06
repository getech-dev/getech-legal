#!/usr/bin/env bash
# Move the live backfills off R2 and onto the VPS disk, without losing progress.
#
# The two long crawls (us-tx-ag-opinions, us-de-session-laws) run under
# supervise-ingest.sh, which restarts them whenever they are not running. So the
# switch is: stop the supervisors, stop the ingests, change where they write,
# start the supervisors again. The ingester resumes from the database — every
# artifact already recorded is skipped — so the cost of the interruption is one
# re-read of the manifest, not a re-download of the corpus.
#
# ORDER MATTERS. The resume path verifies each already-ingested artifact against
# the store before skipping it, so mirror-r2-to-disk.mjs must have COMPLETED
# before this runs. Switch first and every prior artifact reads as missing, which
# trips the failure ratio and kills the run.
set -euo pipefail

WORKER_OLD=870c9295cbd4
WORKER_NEW=getech-authority-store
FS_ROOT=/authority-store

echo "== stopping supervisors =="
pkill -f "supervise-ingest.sh" || echo "  (none running)"
sleep 2

echo "== stopping in-flight ingests =="
pkill -f "ingest-authority-manifest" || echo "  (none running)"
sleep 3

echo "== pointing the supervisor at the disk-backed container =="
sed -i "s/^WORKER=.*/WORKER=${WORKER_NEW}/" /tmp/supervise-ingest.sh
grep "^WORKER=" /tmp/supervise-ingest.sh

echo "== adding the filesystem root to each job =="
for f in /tmp/env-tx-ag /tmp/env-de-sessionlaw; do
  grep -q "^AUTHORITY_FS_ROOT=" "$f" || echo "AUTHORITY_FS_ROOT=${FS_ROOT}" >> "$f"
  echo "  $f -> $(grep '^AUTHORITY_FS_ROOT=' "$f")"
done

echo "== restarting supervisors =="
nohup bash /tmp/supervise-ingest.sh us-tx-ag-opinions /tmp/tx-ag-ingest.log /tmp/env-tx-ag > /dev/null 2>&1 &
nohup bash /tmp/supervise-ingest.sh us-de-session-laws /tmp/de-sessionlaw-ingest.log /tmp/env-de-sessionlaw > /dev/null 2>&1 &
sleep 20

echo "== state =="
pgrep -af "supervise-ingest.sh" || echo "  NO SUPERVISOR RUNNING - investigate"
pgrep -af "ingest-authority-manifest" | head -4 || echo "  no ingest yet (supervisor starts one within 60s)"
echo "  old worker ${WORKER_OLD} is left alone; it still serves the app."
