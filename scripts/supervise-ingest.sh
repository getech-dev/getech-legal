#!/usr/bin/env bash
# supervise-ingest.sh <source-id> <log-path> <env-file>
#
# Restarts an ingest only when it is genuinely not running. The earlier
# supervisors assumed they owned the job, so re-launching one alongside a live
# ingest would have run two writers against the same source concurrently.
#
# Guard order matters: check "already completed" first, then "already running",
# and only then start. Restarting is also deliberately NOT unconditional - a run
# that exits fast and repeatedly is failing deterministically, and hammering the
# publisher is worse than stopping (the lesson from the 7x crash-loop against a
# rate-limited AG server).
set -uo pipefail
SRC="$1"; LOG="$2"; ENVFILE="$3"
WORKER=getech-authority-store
FAST_EXITS=0

# Match the docker exec that actually carries the ingest, not merely any command
# line mentioning the source id - an unrelated shell (or a diagnostic command)
# containing that string would otherwise read as "already running" and the
# supervisor would never restart a job that had in fact died.
running() { pgrep -f "^docker exec .*SOURCE_ID=$SRC .*ingest-authority-manifest" > /dev/null 2>&1; }
finished() { grep -q '"completed":true' "$LOG" 2>/dev/null; }

# Every env value becomes ONE argument, whatever whitespace it contains.
#
# The previous version built these with `$(sed 's/^/-e /' "$ENVFILE" | tr '\n' ' ')`
# unquoted, so PUBLISHER="Office of the Attorney General of Texas" split into
# separate words and docker read "of" as the container name. It never showed up
# because the long backfills were started by hand and the supervisor had not yet
# had to restart one; the first real restart failed instantly with
# "No such container: of". An array is the fix - it is the only form that
# survives a value with a space in it.
build_env_args() {
  ENV_ARGS=()
  while IFS= read -r line || [ -n "$line" ]; do
    [ -z "$line" ] && continue
    case "$line" in \#*) continue ;; esac
    ENV_ARGS+=(-e "$line")
  done < "$ENVFILE"
}

while true; do
  if finished; then
    echo "{\"supervisor\":\"source completed\",\"src\":\"$SRC\",\"at\":\"$(date -u +%FT%TZ)\"}" >> "$LOG"
    exit 0
  fi
  if running; then sleep 60; continue; fi

  echo "{\"supervisor\":\"starting\",\"src\":\"$SRC\",\"at\":\"$(date -u +%FT%TZ)\"}" >> "$LOG"
  START=$(date +%s)
  build_env_args
  docker exec "${ENV_ARGS[@]}" "$WORKER" node /app/ingest-authority-manifest.mjs >> "$LOG" 2>&1
  ELAPSED=$(( $(date +%s) - START ))

  if finished; then continue; fi
  if [ "$ELAPSED" -lt 120 ]; then
    FAST_EXITS=$((FAST_EXITS + 1))
    echo "{\"supervisor\":\"fast exit\",\"seconds\":$ELAPSED,\"consecutive\":$FAST_EXITS}" >> "$LOG"
    if [ "$FAST_EXITS" -ge 3 ]; then
      echo "{\"supervisor\":\"STOPPING - 3 consecutive fast exits, treating as deterministic failure\"}" >> "$LOG"
      exit 1
    fi
  else
    FAST_EXITS=0
  fi
  sleep 60
done
