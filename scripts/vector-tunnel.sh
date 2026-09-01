#!/usr/bin/env bash
# Reach the pgvector sidecar from a developer machine, for the length of a
# session.
#
# WHY THIS EXISTS. Search fuses four passes and one of them is semantic
# (docs/open-us-law-scraped-load.md §7a). The vectors live in `getech-vectors`,
# a container on the VPS's Docker network with NO published ports, so a laptop
# cannot reach it and `VECTOR_DATABASE_URL` is unset locally. The semantic pass
# then returns [] and every local search is lexical-only.
#
# That is not a small difference and it is silent. Measured 2026-09-01: a New
# York landlord-tenant search run locally surfaced taxicab-medallion leasing
# rules alongside the right authorities, because the loose OR pass was the only
# thing ranking and nothing was there to outrank it. The same search in
# production has the semantic pass. A laptop that quietly behaves like a
# different product is how "it looked fine locally" happens.
#
# WHY NOT A LOCAL COPY. The alternative is pgvector locally plus a re-embed.
# pgvector is not installed in the local Postgres 17 and there is no Docker on
# this machine, and the vectors already exist — 2.2M of them, across 53 states,
# already paid for. Tunnelling reads what production reads.
#
# THIS IS A PRODUCTION DATABASE. Search only ever reads from it, and nothing in
# this repo writes to it except scripts/embed-open-us-law.mjs, which is run
# deliberately. Close the tunnel when the session ends — `--close` does it —
# rather than leaving a forwarded port to a live database open on a laptop.
#
# Usage:
#   scripts/vector-tunnel.sh            # open, and print the URL to export
#   scripts/vector-tunnel.sh --close    # shut it down
set -uo pipefail

PORT="${VECTOR_TUNNEL_PORT:-5433}"
KEY="${GETECH_SSH_KEY:-$HOME/.ssh/id_ed25519_getech_dev}"
HOST="${GETECH_VPS:-root@161.129.65.119}"
# The container's address on the Coolify network. It has no published port, so
# the forward targets the container IP rather than the host's loopback.
TARGET="${VECTOR_CONTAINER_IP:-10.0.1.12}:5432"

# The tunnel is found by the port it holds, not by a process pattern.
#
# Git Bash on Windows ships neither pgrep nor pkill, so the obvious
# `pkill -f "L5433:..."` close path dies with "command not found". Dropping
# ssh's -f and backgrounding with & instead does not work either: the script
# then never returns, because the shell waits on its own child. So ssh keeps
# -f (it forks and the parent exits, which makes $! useless), and the survivor
# is located through netstat by the port it is listening on.
listener() {
  netstat -ano 2>/dev/null \
    | tr -d '\r' \
    | awk -v p=":${PORT}" '$1 ~ /^TCP$/ && $2 ~ p"$" && $4 == "LISTENING" { print $5; exit }'
}

if [ "${1:-}" = "--close" ]; then
  PID="$(listener)"
  if [ -n "$PID" ]; then
    # Windows PIDs are not Git Bash job numbers; taskkill is the one that works.
    taskkill //PID "$PID" //F >/dev/null 2>&1 && echo "tunnel on :${PORT} closed (pid ${PID})" \
      || { kill "$PID" 2>/dev/null && echo "tunnel on :${PORT} closed (pid ${PID})"; }
  else
    echo "no tunnel on :${PORT}"
  fi
  exit 0
fi

if [ -n "$(listener)" ]; then
  echo "tunnel already open on :${PORT}"
else
  ssh -f -N -o ExitOnForwardFailure=yes -o ConnectTimeout=20 \
      -i "$KEY" -L "${PORT}:${TARGET}" "$HOST" || {
    echo "could not open the tunnel — is the key at $KEY and the VPS reachable?" >&2
    exit 1
  }
  echo "tunnel open on :${PORT}"
fi

# The credential is read from the VPS rather than stored here, so this script
# carries no secret and cannot go stale against a rotation.
#
# IT IS WRITTEN TO A FILE, NEVER PRINTED. The first version of this script
# echoed `export VECTOR_DATABASE_URL='postgres://vec:<password>@...'` to stdout,
# which put a live production password into a terminal transcript the moment
# anyone ran it — and that password then had to be rotated. Printing a secret is
# indistinguishable from publishing it: scrollback, screen shares, CI logs and
# session transcripts all keep it.
URL="$(ssh -i "$KEY" "$HOST" 'cat /root/.vec-url' | sed "s#@getech-vectors:5432#@localhost:${PORT}#")"
OUT="${TMPDIR:-/tmp}/getech-vector-url"
umask 077
printf 'export VECTOR_DATABASE_URL=%s\n' "'$URL'" > "$OUT"

echo
echo "credential written to ${OUT} (not printed)"
echo "  source ${OUT}"
echo
echo "Verify:  source ${OUT} && psql \"\$VECTOR_DATABASE_URL\" -c 'select count(*) from section_embeddings'"
echo "Close:   scripts/vector-tunnel.sh --close"
