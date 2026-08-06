#!/usr/bin/env bash
# run-to-prod.sh <source-id> [<source-id> ...]
#
# Runs a source, promotes it straight into production (R2 + Postgres), verifies
# row-count parity, and only then clears its staging directory.
#
# Owner requirement: "everything should be in prod and never on staging."
# Staging is therefore EPHEMERAL — a per-source scratch area that exists only
# between fetch and promote, never a resting place.
#
# Safety: staging for a source is deleted ONLY after its DB row count is
# confirmed >= its staged file count. A short count leaves staging intact and
# exits non-zero. Data loss is worse than leftover disk.

set -uo pipefail
IMG=127.0.0.1:5000/getech-legal-worker:d84e1c7-worker
WORKER=kz5xkudrs1iy7jtibhxj8ntf-145611913152
WORK=/opt/getech-claude
STAGE=/srv/getech-staging
BASE="$STAGE/getech-legal/authority-index/us-state"
LOG=/var/log/getech-claude
mkdir -p "$LOG"

overall=0
for SRC in "$@"; do
  echo "═══ $SRC ═══"
  cfg="$WORK/sources/$SRC.json"
  [ -f "$cfg" ] || { echo "  ✗ no config $cfg"; overall=1; continue; }

  # 1. fetch
  # SECURITY: never pass a secret as a docker run argument. Process arguments
  # are world-readable via `ps` to every user on the host. Use a 0600 env-file
  # that exists only for the duration of this run and is removed immediately.
  ENVF=$(mktemp)
  chmod 600 "$ENVF"
  if [ -f "$WORK/.nyc-key" ]; then
    printf 'SOURCE_API_KEY=%s\n' "$(cat "$WORK/.nyc-key")" > "$ENVF"
  else
    : > "$ENVF"
  fi
  docker run --rm --network host --env-file "$ENVF" \
    -v "$WORK":/work:ro -v "$STAGE":/staging -w /work "$IMG" \
    node /work/archetype-runner.mjs --config="/work/sources/$SRC.json" --out=/staging \
    > "$LOG/$SRC.log" 2>&1
  rc=$?
  rm -f "$ENVF"
  grep -E '"artifacts"|"completeness"|"anomalies"|CIRCUIT BREAKER|TRAP TEST FAILED' "$LOG/$SRC.log" | head -5 | sed 's/^/  /'
  if [ $rc -ne 0 ]; then echo "  ✗ fetch exited $rc — NOT promoting, staging kept"; overall=1; continue; fi

  staged=$(find "$BASE/$SRC" -type f 2>/dev/null | wc -l)
  [ "$staged" -eq 0 ] && { echo "  ✗ nothing staged"; overall=1; continue; }

  # 2. promote to prod
  # The trailing /. MERGES into an existing /staging. Without it, docker cp
  # nests the tree at /staging/getech-staging the moment /staging already
  # exists, and the promoter then reads a stale path and finds nothing.
  docker cp "$STAGE/." "$WORKER:/staging" >/dev/null 2>&1
  docker cp "$WORK/promote-staging.mjs" "$WORKER:/app/promote-staging.mjs" >/dev/null 2>&1

  # Preflight: the container must hold exactly what the host holds. An in-flight
  # copy previously let the promoter walk a half-written tree and abort the batch.
  cont=$(docker exec "$WORKER" sh -c "find /staging/getech-legal/authority-index/us-state/$SRC -type f 2>/dev/null | wc -l" | tr -dc '0-9')
  cont=${cont:-0}
  if [ "$cont" -ne "$staged" ]; then
    echo "  ✗ PREFLIGHT FAIL: staged=$staged container=$cont — copy incomplete, refusing to promote"
    overall=1; continue
  fi

  # --only keeps this invocation to its own source: without it a concurrent
  # session's staged sources get promoted by whichever run happens to be first.
  docker exec -w /app "$WORKER" node promote-staging.mjs /staging --only="$SRC" >> "$LOG/$SRC.log" 2>&1

  # 3. verify parity from the DB itself, not the promoter's own summary
  indb=$(docker exec "$WORKER" node -e '
    const pg=require("pg");const p=new pg.Pool({connectionString:process.env.DATABASE_URL});
    p.query("select count(*)::int c from authority_raw_objects where source_id=$1",[process.argv[1]])
     .then(r=>{console.log(r.rows[0].c);p.end();}).catch(()=>{console.log(0);p.end();});' "$SRC" 2>/dev/null | tr -dc '0-9')
  indb=${indb:-0}
  echo "  staged=$staged  in_corpus=$indb"

  # 4. clear staging ONLY on verified parity
  if [ "$indb" -ge "$staged" ]; then
    rm -rf "${BASE:?}/$SRC"
    docker exec "$WORKER" rm -rf "/staging/getech-legal/authority-index/us-state/$SRC" 2>/dev/null
    echo "  ✅ in prod, staging cleared"
  else
    echo "  ⚠ SHORT ($indb < $staged) — staging KEPT for investigation"
    overall=1
  fi
done
exit $overall
