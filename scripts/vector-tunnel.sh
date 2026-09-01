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

if [ "${1:-}" = "--close" ]; then
  # Match the forward spec, not the word "ssh": a bare pkill -f ssh on a
  # developer machine is a good way to kill the session you are typing in.
  pkill -f "[L]${PORT}:${TARGET}" && echo "tunnel on :${PORT} closed" || echo "no tunnel on :${PORT}"
  exit 0
fi

if pgrep -f "[L]${PORT}:${TARGET}" >/dev/null; then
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
URL="$(ssh -i "$KEY" "$HOST" 'cat /root/.vec-url' | sed "s#@getech-vectors:5432#@localhost:${PORT}#")"
echo
echo "export VECTOR_DATABASE_URL='${URL}'"
echo
echo "Add that to your shell, or put it in .env.local for the dev server."
echo "Verify:  psql \"\$VECTOR_DATABASE_URL\" -c 'select count(*) from section_embeddings'"
