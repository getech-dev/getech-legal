#!/usr/bin/env bash
# Monthly: refresh the scrapers, then re-pull the published snapshot.
#
# Runs from cron on the VPS. Two independent things, in this order:
#
#   1. git pull the Apache-2.0 scrapers. These target LIVE government sites and
#      break when a site is redesigned, so the upstream fixes are the reason to
#      track the repo at all rather than vendoring a copy and forgetting it.
#   2. fetch-open-us-law.mjs against the publisher's manifest. Snapshots are
#      quarterly, so most months this is a no-op that re-verifies what is
#      already on disk — which is the point. A monthly integrity check costs
#      minutes and catches bit-rot before a lawyer's citation does.
#
# A new snapshot version lands in its OWN directory. Nothing that serves the
# product is repointed by this script; promoting a new version is a separate,
# deliberate act.
set -uo pipefail

REPO=/opt/open-us-law
STORE=getech-authority-store
STAMP=$(date -u +%FT%TZ)
echo "=== refresh-open-us-law $STAMP ==="

if [ -d "$REPO/.git" ]; then
  echo "-- pulling scrapers --"
  BEFORE=$(git -C "$REPO" rev-parse --short HEAD 2>/dev/null || echo none)
  git -C "$REPO" pull --ff-only 2>&1 | tail -3
  AFTER=$(git -C "$REPO" rev-parse --short HEAD 2>/dev/null || echo none)
  echo "scrapers ${BEFORE} -> ${AFTER}"
  [ "$BEFORE" != "$AFTER" ] && echo "SCRAPERS CHANGED - review before the next state run"
else
  echo "-- cloning scrapers --"
  git clone --depth 50 https://github.com/Vaquill-AI/open-us-law.git "$REPO" 2>&1 | tail -2
fi

echo "-- fetching snapshot --"
docker exec -e CONCURRENCY=6 "$STORE" node /app/fetch-open-us-law.mjs 2>&1 | tail -2

echo "=== done $STAMP ==="
