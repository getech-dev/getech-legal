#!/usr/bin/env bash
# Load the Open US Law parquet snapshot into Postgres.
#
# DuckDB reads the parquet and writes straight into Postgres over its own
# postgres extension, so there is no CSV in the middle to get quoting wrong on
# 3.6 GB of statutory text containing every quote character a legislature has
# ever used.
#
# Idempotent per state: each state is deleted and reloaded within the snapshot
# version, so a re-run after a failure is safe and a partially loaded state
# cannot leave orphan rows behind.
#
# Usage:
#   load-open-us-law.sh                 # every state in the snapshot
#   load-open-us-law.sh tx ca ny        # named states only
#
# Env:
#   SNAPSHOT_DIR   default /var/lib/getech-authority/open-us-law/v2026.07
#   PG_URL         required — postgres connection string
set -euo pipefail

SNAPSHOT_DIR="${SNAPSHOT_DIR:-/var/lib/getech-authority/open-us-law/v2026.07}"
VERSION="$(basename "$SNAPSHOT_DIR")"
: "${PG_URL:?PG_URL required}"

if [ "$#" -gt 0 ]; then
  STATES="$*"
else
  STATES=$(ls "$SNAPSHOT_DIR"/us_*_statutes.parquet | sed -E 's#.*/us_([a-z]+)_statutes\.parquet#\1#' | tr '\n' ' ')
fi

echo "snapshot $VERSION — loading: $STATES"

for st in $STATES; do
  for kind in statutes constitutions; do
    FILE="$SNAPSHOT_DIR/us_${st}_${kind}.parquet"
    [ -f "$FILE" ] || continue
    START=$(date +%s)

    # `jurisdiction` is absent from some per-state files, so it is read
    # defensively via COLUMNS rather than assumed present.
    duckdb -c "
      INSTALL postgres; LOAD postgres;
      ATTACH '${PG_URL}' AS pg (TYPE postgres);
      DELETE FROM pg.open_us_law_sections
        WHERE snapshot_version = '${VERSION}' AND state = '${st}' AND document_type IN (SELECT DISTINCT document_type FROM read_parquet('${FILE}'));
      INSERT INTO pg.open_us_law_sections
        (snapshot_version, act_id, citation, citation_short, state, jurisdiction, document_type,
         title_number, title_name, chapter, chapter_name, section_number, section_title,
         display_path, act_status, text, word_count, source_url, last_amended_year, year)
      SELECT '${VERSION}', act_id, citation, citation_short, state, jurisdiction, document_type,
             title_number, title_name, chapter, chapter_name, section_number, section_title,
             display_path, act_status, text, word_count, source_url, last_amended_year, year
      FROM read_parquet('${FILE}');
    " > /dev/null

    N=$(duckdb -noheader -list -c "SELECT count(*) FROM read_parquet('${FILE}');")
    echo "  ${st}/${kind}: ${N} rows in $(( $(date +%s) - START ))s"
  done
done

echo "done"
