#!/usr/bin/env bash
# verify-sources.sh — hourly read-only health check for authority sources.
#
# Detects the failure mode this project is prone to: SILENT SUCCESS.
# A run status of "completed" proves nothing; these checks do:
#   1. the known-good artifact still returns real content (magic/marker)
#   2. the trap still holds  (fabricated path must NOT look real)
#   3. the host is not rate-limiting us (403/429 watch)
#
# READ-ONLY. Fetches a small rotating slice each hour so every source is
# covered ~daily at trivial request volume. Writes JSONL + a status file.
# Touches no corpus, no R2, no Postgres, no worker, no Coolify.

set -uo pipefail
UA="getech-legal/1.0 (source health check; +contact: net@aa.ag)"
LOG_DIR="${LOG_DIR:-/var/log/getech-claude}"
LOG="$LOG_DIR/verify.jsonl"
STATUS="$LOG_DIR/status.txt"
SLICE_SIZE="${SLICE_SIZE:-4}"
mkdir -p "$LOG_DIR"

# id | real_url | fake_url | expect (PDF|marker string)
SOURCES=(
"us-nv-nrs|https://www.leg.state.nv.us/NRS/NRS-001.html|https://www.leg.state.nv.us/NRS/NRS-999.html|NRS"
"us-fl-session-laws|https://laws.flrules.org/2026/1|https://laws.flrules.org/2026/99999|PDF"
"us-fl-admin-code|https://flrules.org/gateway/Browse.asp|https://flrules.org/gateway/ZZnope.asp|Department"
"us-sc-code|https://www.scstatehouse.gov/code/t01c001.php|https://www.scstatehouse.gov/code/t99c999.php|SECTION"
"us-or-ors|https://www.oregonlegislature.gov/bills_laws/ors/ors001.html|https://www.oregonlegislature.gov/bills_laws/ors/ors999.html|ORS"
"us-wv-code|https://code.wvlegislature.gov/1-1-1/|https://code.wvlegislature.gov/99-99-99/|Chapter"
# us-mi-mcl REMOVED 2026-08-05: host began serving an active CAPTCHA (error 426,
# "User validation required"). Active bot-challenge = hard line. Do not probe or
# ingest. Reclassified BLOCKED in build-ready-specs.md. Stop hitting this host.
"us-ri-statutes|https://webserver.rilegislature.gov/Statutes/TITLE1/1-1/INDEX.HTM|https://webserver.rilegislature.gov/Statutes/TITLE99/99-9/INDEX.HTM|1-1-"
"us-la-rs|https://www.legis.la.gov/legis/Law.aspx?d=108719|https://www.legis.la.gov/legis/Law.aspx?d=99999999|RS"
"us-wy-statutes|https://www.wyoleg.gov/statutes/compress/title01.pdf|https://www.wyoleg.gov/statutes/compress/title99.pdf|PDF"
"us-oh-orc|https://codes.ohio.gov/ohio-revised-code/section-1.01|https://codes.ohio.gov/ohio-revised-code/section-999.99|Revised Code"
"us-il-courtrules|https://www.illinoiscourts.gov/rules/supreme-court-rules?a=viii|https://www.illinoiscourts.gov/rules/supreme-court-rules?a=zzz|Rule"
"us-ca-statutes-bulk|https://downloads.leginfo.legislature.ca.gov/pubinfo_2025.zip|https://downloads.leginfo.legislature.ca.gov/pubinfo_9999.zip|HEAD"
"us-de-eo|https://governor.delaware.gov/executive-orders/executive-order-10/|https://governor.delaware.gov/executive-orders/executive-order-99999/|Executive Order"
"us-va-code|https://law.lis.virginia.gov/vacode/title1/|https://law.lis.virginia.gov/vacode/title999/|Code of Virginia"
"us-wi-statutes|https://docs.legis.wisconsin.gov/statutes/statutes/48|https://docs.legis.wisconsin.gov/statutes/statutes/9999|Chapter"
)

ts(){ date -u +%Y-%m-%dT%H:%M:%SZ; }
jlog(){ printf '%s\n' "$1" >> "$LOG"; }

total=${#SOURCES[@]}
hour=$(date -u +%-H)
start=$(( (hour * SLICE_SIZE) % total ))
ok=0; fail=0; details=""

for ((i=0;i<SLICE_SIZE;i++)); do
  idx=$(( (start + i) % total ))
  IFS='|' read -r id real fake expect <<< "${SOURCES[$idx]}"

  if [ "$expect" = "HEAD" ]; then
    code=$(curl -sI -m 45 -A "$UA" -o /dev/null -w '%{http_code}' "$real")
    rbytes=$(curl -sI -m 45 -A "$UA" "$real" | grep -i '^content-length:' | tr -dc '0-9')
    body_ok=$([ "$code" = "200" ] && [ "${rbytes:-0}" -gt 1000000 ] && echo 1 || echo 0)
    fcode=$(curl -sI -m 20 -A "$UA" -o /dev/null -w '%{http_code}' "$fake")
    trap_ok=$([ "$fcode" != "200" ] && echo 1 || echo 0)
  else
    # single fetch to a temp file: avoids double-fetching and avoids the
    # pipefail + `grep -q` SIGPIPE trap (grep -q exits early, printf takes
    # SIGPIPE, pipefail reports a SUCCESSFUL match as a failure).
    rtmp=$(mktemp); ftmp=$(mktemp)
    code=$(curl -s -m 45 -A "$UA" -o "$rtmp" -w '%{http_code}' "$real")
    rbytes=$(wc -c < "$rtmp" | tr -d ' ')
    if [ "$expect" = "PDF" ]; then
      head4=$(head -c 4 "$rtmp")
      body_ok=$([ "$head4" = "%PDF" ] && echo 1 || echo 0)
    else
      hits=$(grep -ciF "$expect" "$rtmp" || true)
      body_ok=$([ "${hits:-0}" -gt 0 ] && echo 1 || echo 0)
    fi
    fcode=$(curl -s -m 20 -A "$UA" -o "$ftmp" -w '%{http_code}' "$fake")
    if [ "$fcode" != "200" ]; then trap_ok=1
    elif [ "$(md5sum < "$rtmp" | cut -d" " -f1)" != "$(md5sum < "$ftmp" | cut -d" " -f1)" ]; then trap_ok=1
    else trap_ok=0; fi
    rm -f "$rtmp" "$ftmp"
  fi

  throttled=$([ "$code" = "429" ] || [ "$code" = "403" ] && echo 1 || echo 0)
  if [ "$body_ok" = "1" ] && [ "$trap_ok" = "1" ] && [ "$throttled" = "0" ]; then
    verdict="ok"; ok=$((ok+1))
  else
    verdict="FAIL"; fail=$((fail+1))
    details="$details\n  ✗ $id http=$code bytes=${rbytes:-0} content_ok=$body_ok trap_ok=$trap_ok throttled=$throttled"
  fi
  jlog "{\"t\":\"$(ts)\",\"source\":\"$id\",\"verdict\":\"$verdict\",\"http\":\"$code\",\"bytes\":${rbytes:-0},\"content_ok\":$body_ok,\"trap_ok\":$trap_ok,\"throttled\":$throttled}"
done

{
  echo "last_run: $(ts)   slice: $start..$((start+SLICE_SIZE-1)) of $total"
  echo "result:   ok=$ok fail=$fail"
  [ "$fail" -gt 0 ] && printf 'ALERTS:%b\n' "$details"
  [ "$fail" -eq 0 ] && echo "ALERTS:  none"
} > "$STATUS"

echo "verify: ok=$ok fail=$fail (slice $start..$((start+SLICE_SIZE-1)) of $total)"
[ "$fail" -gt 0 ] && exit 1 || exit 0
