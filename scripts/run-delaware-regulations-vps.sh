#!/usr/bin/env bash
set -euo pipefail
/tmp/de-curl-venv/bin/python /tmp/build-delaware-regulation-manifest-vps.py /tmp/de-regulation-manifest.json
docker cp /tmp/de-regulation-manifest.json 870c9295cbd4:/tmp/de-regulation-manifest.json
docker cp /tmp/ingest-delaware-authority.mjs 870c9295cbd4:/app/ingest-delaware-authority.mjs
docker exec -e MODE=regulations -e REGULATION_MANIFEST_FILE=/tmp/de-regulation-manifest.json 870c9295cbd4 node /app/ingest-delaware-authority.mjs
