"""Resolve real PDF URLs for the 18,837 Texas AG opinions and emit an ingest
manifest.

Filename case is NOT uniform across eras (1943/O-5740.pdf is 200 while
o-5740.pdf is 404; 2026/kp-0522.pdf is lowercase).  A 404 during bulk fetch is
therefore NOT evidence of absence until the convention is confirmed - guessing
would convert real opinions into phantom 404s, which is indistinguishable from
"does not exist".  So: try candidate casings, learn the winner per
(attorney-general, year), and reuse it.  Anything still unresolved is recorded
as an anomaly rather than dropped.

Robots: honest UA, no impersonation.  Only /sites/default/files/opinion-files/
is touched - never /node/ (disallowed) and never ?page= (disallowed).

Usage:  build-texas-ag-manifest.py <inventory.json> <out.json> [delay] [limit]
"""

import json
import sys
import time
from collections import defaultdict

import requests

INVENTORY = sys.argv[1] if len(sys.argv) > 1 else "/tmp/tx-ag-inventory.json"
OUT = sys.argv[2] if len(sys.argv) > 2 else "/tmp/tx-ag-manifest.json"
DELAY = float(sys.argv[3]) if len(sys.argv) > 3 else 1.5
LIMIT = int(sys.argv[4]) if len(sys.argv) > 4 else 0

CONTACT = "net@aa.ag"
UA = f"GetechLegalBot/1.0 (legal-research corpus of public-domain state law; contact: {CONTACT})"
BASE = "https://www.texasattorneygeneral.gov/sites/default/files/opinion-files/opinion"

session = requests.Session()
session.headers.update({"User-Agent": UA, "Accept": "*/*"})

data = json.load(open(INVENTORY, encoding="utf-8"))
rows = data["inventory"]
if LIMIT:
    rows = rows[:LIMIT]

# Resume support: a long run should never restart from zero.
try:
    prior = json.load(open(OUT, encoding="utf-8"))
    resolved = {r["stable"]: r for r in prior.get("items", [])}
    anomalies = prior.get("anomalies", [])
except Exception:  # noqa: BLE001
    resolved, anomalies = {}, []

convention = {}  # (ag, year) -> formatter name


def candidates(label):
    """Casing variants to try, most likely first."""
    return [("asis", label), ("lower", label.lower()), ("upper", label.upper())]


def head(url):
    for attempt in range(4):
        time.sleep(DELAY)
        try:
            r = session.get(url, timeout=60, stream=True)
            code = r.status_code
            ctype = (r.headers.get("content-type") or "").split(";")[0]
            length = r.headers.get("content-length")
            r.close()
            if code in (403, 429):
                print(json.dumps({"throttled": code, "attempt": attempt + 1}), flush=True)
                time.sleep(30 + attempt * 15)
                continue
            return code, ctype, length
        except Exception as exc:  # noqa: BLE001
            print(json.dumps({"err": str(exc)[:60]}), flush=True)
            time.sleep(5)
    return 0, "", None


done = 0
for row in rows:
    stable = f"{row['ag']}/{row['year']}/{row['label']}"
    if stable in resolved:
        continue
    key = (row["ag"], row["year"])
    order = candidates(row["label"])
    if key in convention:  # known convention first - usually one request
        order.sort(key=lambda c: c[0] != convention[key])

    hit = None
    for name, variant in order:
        code, ctype, length = head(f"{BASE}/{row['year']}/{variant}.pdf")
        if code == 200 and "pdf" in ctype:
            hit = (name, variant, length)
            convention[key] = name
            break
    if hit is None:
        anomalies.append({"stable": stable, "reason": "no casing variant returned a PDF",
                          "label": row["label"], "year": row["year"], "ag": row["ag"]})
    else:
        name, variant, length = hit
        resolved[stable] = {
            "url": f"{BASE}/{row['year']}/{variant}.pdf",
            "stable": stable, "extension": "pdf",
            "metadata": {"attorneyGeneral": row["ag"], "year": row["year"],
                         "opinionLabel": row["label"], "series": row["prefix"].upper(),
                         "number": row["number"], "filenameCase": name},
        }
    done += 1
    if done % 50 == 0:
        with open(OUT, "w", encoding="utf-8") as fh:
            json.dump({"items": list(resolved.values()), "anomalies": anomalies}, fh)
        print(json.dumps({"resolved": len(resolved), "anomalies": len(anomalies),
                          "processed": done, "total": len(rows)}), flush=True)

with open(OUT, "w", encoding="utf-8") as fh:
    json.dump({"items": list(resolved.values()), "anomalies": anomalies}, fh)

by_case = defaultdict(int)
for item in resolved.values():
    by_case[item["metadata"]["filenameCase"]] += 1
print(json.dumps({"completed": True, "resolved": len(resolved), "anomalies": len(anomalies),
                  "expected": len(data["inventory"]), "casingUsed": dict(by_case)}), flush=True)
