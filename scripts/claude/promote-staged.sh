#!/usr/bin/env bash
# promote-staged.sh <source-id> [<source-id> ...]
#
# Promotes ALREADY-STAGED artifacts into production (R2 + Postgres) without
# re-fetching them. Sibling of run-to-prod.sh, which fetches first; use this one
# to drain a staging directory that was filled by an earlier run, so a source
# that took hours to crawl politely is never re-crawled just to be promoted.
#
# Owner requirement: "everything should be in prod and never on staging."
#
# Why the preflight exists: on 2026-08-06 a promotion ran while `docker cp` was
# still copying, so the container saw a half-written tree. readdir hit a path
# that had not landed yet, the whole batch aborted, and us-sc-code was left at
# 32 of 1304 rows while us-tx-court-rules never ran at all. The DB reported no
# error. This script therefore proves the container's file count equals the
# host's BEFORE promoting, and promotes one source at a time.
#
# Safety: staging for a source is deleted ONLY after its DB row count is
# confirmed >= its staged file count. A short count leaves staging intact.

set -uo pipefail
WORKER=kz5xkudrs1iy7jtibhxj8ntf-145611913152
WORK=/opt/getech-claude
STAGE=/srv/getech-staging
REL=getech-legal/authority-index/us-state
BASE="$STAGE/$REL"
LOG=/var/log/getech-claude
mkdir -p "$LOG"

[ $# -gt 0 ] || { echo "usage: promote-staged.sh <source-id> [...]"; exit 2; }

# Sync host staging into the container, then WAIT for it to settle. The trailing
# /. merges into the existing /staging instead of nesting a getech-staging dir.
echo "── syncing staging into worker ──"
docker cp "$WORK/promote-staging.mjs" "$WORKER:/app/promote-staging.mjs" || exit 1
docker cp "$STAGE/." "$WORKER:/staging" || exit 1

overall=0
for SRC in "$@"; do
  echo "═══ $SRC ═══"
  host=$(find "$BASE/$SRC" -type f 2>/dev/null | wc -l)
  if [ "$host" -eq 0 ]; then echo "  ✗ nothing staged on host"; overall=1; continue; fi

  # PREFLIGHT: container must hold exactly what the host holds.
  cont=$(docker exec "$WORKER" sh -c "find /staging/$REL/$SRC -type f 2>/dev/null | wc -l" | tr -dc '0-9')
  cont=${cont:-0}
  if [ "$cont" -ne "$host" ]; then
    echo "  ✗ PREFLIGHT FAIL: host=$host container=$cont — copy incomplete, refusing to promote"
    overall=1; continue
  fi
  echo "  preflight ok: host=$host container=$cont"

  docker exec -w /app "$WORKER" node promote-staging.mjs /staging --only="$SRC" \
    > "$LOG/promote-$SRC.log" 2>&1
  prc=$?
  grep -E 'uploaded=|ABORTED|❌|✅' "$LOG/promote-$SRC.log" | head -10 | sed 's/^/  /'

  # Verify parity from the DB itself, not the promoter's own summary.
  indb=$(docker exec "$WORKER" node -e '
    const pg=require("pg");const p=new pg.Pool({connectionString:process.env.DATABASE_URL});
    p.query("select count(*)::int c from authority_raw_objects where source_id=$1",[process.argv[1]])
     .then(r=>{console.log(r.rows[0].c);p.end();}).catch(()=>{console.log(0);p.end();});' "$SRC" 2>/dev/null | tr -dc '0-9')
  indb=${indb:-0}
  echo "  staged=$host  in_corpus=$indb  (promoter exit $prc)"

  if [ "$indb" -ge "$host" ]; then
    rm -rf "${BASE:?}/$SRC"
    docker exec "$WORKER" rm -rf "/staging/$REL/$SRC" 2>/dev/null
    echo "  ✅ in prod, staging cleared"
  else
    echo "  ⚠ SHORT ($indb < $host) — staging KEPT for investigation"
    overall=1
  fi
done
exit $overall
