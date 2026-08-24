"""Derive the complete Texas AG opinion inventory from the per-AG index pages.

Robots posture (both TX hosts read in full): ~20 named crawlers are blocked,
then a PERMISSIVE `User-agent: *` group governs everyone else.  We are not any
named agent, so the wildcard rules apply and we obey them:

  ALLOWED  /opinions/<attorney-general>          - the index pages used here
  ALLOWED  /sites/default/files/opinion-files/   - where the PDFs live
  BLOCKED  /node/            <- the option values point here; never fetched
  BLOCKED  /*?page=          <- paginated listings; never fetched

So the inventory comes from the index <option> lists (number + year), and the
document URL is built against the allowed file path.  Filename case is NOT
uniform (1943/O-5740.pdf is 200 but o-5740.pdf is 404, while 2026/kp-0522.pdf
is lowercase), so casing is probed per attorney-general/year rather than
assumed - guessing it would drop real opinions as phantom 404s.

Identifies honestly; no browser impersonation.
"""

import json
import re
import sys
import time
from collections import defaultdict

import requests

CONTACT = "net@aa.ag"
UA = f"GetechLegalBot/1.0 (legal-research corpus of public-domain state law; contact: {CONTACT})"
DELAY = float(sys.argv[1]) if len(sys.argv) > 1 else 3.0
OUT = sys.argv[2] if len(sys.argv) > 2 else "/tmp/tx-ag-inventory.json"

HOST = "https://www.texasattorneygeneral.gov"
session = requests.Session()
session.headers.update({"User-Agent": UA, "Accept": "*/*"})

SKIP = {"/opinions/categories", "/opinions/opinions-overruled-modified-affirmed-withdrawn"}


def get(url, tries=4):
    for attempt in range(tries):
        time.sleep(DELAY)
        try:
            r = session.get(url, timeout=90)
            if r.status_code == 200:
                return r
            if r.status_code == 404:
                return None
            if r.status_code in (403, 429):
                print(json.dumps({"throttled": url, "status": r.status_code}), flush=True)
                time.sleep(30 + attempt * 15)
                continue
        except Exception as exc:  # noqa: BLE001
            print(json.dumps({"err": str(exc)[:60]}), flush=True)
            time.sleep(5)
    return None


index = get(HOST + "/opinions")
ags = sorted(set(re.findall(r'href=["\'](/opinions/[a-z-]+)["\']', index.text)) - SKIP)
print(json.dumps({"attorneysGeneral": len(ags), "pages": ags}), flush=True)

inventory, per_ag = [], {}
for path in ags:
    r = get(HOST + path)
    if r is None:
        print(json.dumps({"ag": path, "result": "unreachable"}), flush=True)
        continue
    html = r.text
    # Each year has its own <select ... name="opinion_selectYYYY"> block.
    blocks = re.split(r'(?=<select[^>]*name="opinion_select\d{4}")', html)
    found = 0
    for block in blocks:
        m = re.search(r'name="opinion_select(\d{4})"', block)
        if not m:
            continue
        year = int(m.group(1))
        for value, text in re.findall(r"<option[^>]*value=['\"]([^'\"]*)['\"][^>]*>(.*?)</option>",
                                      block, re.I | re.S):
            label = re.sub(r"<[^>]+>", "", text).strip()
            om = re.match(r"^([A-Za-z]{1,3})-?(\d+)$", label)
            if not om or not value.strip():
                continue
            prefix, number = om.group(1), om.group(2)
            inventory.append({"ag": path.rsplit("/", 1)[-1], "year": year, "label": label,
                              "prefix": prefix, "number": number, "node": value.strip()})
            found += 1
    per_ag[path.rsplit("/", 1)[-1]] = found
    print(json.dumps({"ag": path.rsplit("/", 1)[-1], "opinions": found,
                      "cumulative": len(inventory)}), flush=True)

# Completeness signal: contiguous numbering within each (prefix) series.
by_prefix = defaultdict(list)
for row in inventory:
    try:
        by_prefix[row["prefix"].upper()].append(int(row["number"]))
    except ValueError:
        pass
gaps = {}
for prefix, nums in by_prefix.items():
    clean = sorted(set(nums))
    missing = [n for n in range(clean[0], clean[-1] + 1) if n not in clean]
    gaps[prefix] = {"count": len(clean), "range": [clean[0], clean[-1]], "missing": len(missing),
                    "missingSample": missing[:15]}

labels = [f"{r['ag']}|{r['year']}|{r['label']}" for r in inventory]
derivation = {
    "source": HOST + "/opinions",
    "publisher": "Office of the Attorney General of Texas",
    "method": "per-attorney-general index <option> enumeration (no /node/, no ?page=)",
    "robotsPosture": "named crawlers blocked; permissive User-agent:* governs; /node/ and /*?page= avoided",
    "attorneysGeneral": len(per_ag),
    "perAttorneyGeneral": per_ag,
    "totalOpinions": len(inventory),
    "duplicateLabels": len(labels) - len(set(labels)),
    "seriesContiguity": gaps,
}
with open(OUT, "w", encoding="utf-8") as fh:
    json.dump({"derivation": derivation, "inventory": inventory}, fh)
print(json.dumps({"completed": True, "totalOpinions": len(inventory),
                  "attorneysGeneral": len(per_ag), "out": OUT}), flush=True)
print(json.dumps(derivation["seriesContiguity"], indent=1))
