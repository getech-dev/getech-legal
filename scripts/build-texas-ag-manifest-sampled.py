"""Build the Texas AG manifest by SAMPLING filename case per partition.

The per-opinion resolution pass costs one request per opinion (18,837) and the
ingester then fetches every one of those same documents again - roughly 37,000
requests for 18,837 artifacts.  Filename case is a property of the
(attorney-general, year) partition, not of the individual opinion, so it can be
learned from a handful of probes per partition (~90 partitions, <=4 probes each)
and applied to the rest.  That is ~350 requests instead of 18,837.

A predicted URL that turns out to be wrong is not lost: the ingester asserts the
response is a real PDF, so a miss surfaces as a recorded anomaly rather than a
silent gap.  This is the same rule as elsewhere - a 404 is never evidence of
absence, it is evidence that the convention needs re-probing.

Usage:  build-texas-ag-manifest-sampled.py <inventory.json> <out.json> [delay]
"""

import json
import sys
import time
from collections import defaultdict

import requests

INVENTORY = sys.argv[1] if len(sys.argv) > 1 else "/tmp/tx-ag-inventory.json"
OUT = sys.argv[2] if len(sys.argv) > 2 else "/tmp/tx-ag-manifest-sampled.json"
DELAY = float(sys.argv[3]) if len(sys.argv) > 3 else 0.8

CONTACT = "net@aa.ag"
UA = f"GetechLegalBot/1.0 (legal-research corpus of public-domain state law; contact: {CONTACT})"
BASE = "https://www.texasattorneygeneral.gov/sites/default/files/opinion-files/opinion"

session = requests.Session()
session.headers.update({"User-Agent": UA, "Accept": "*/*"})

data = json.load(open(INVENTORY, encoding="utf-8"))
rows = data["inventory"]

partitions = defaultdict(list)
for row in rows:
    partitions[(row["ag"], row["year"])].append(row)
print(json.dumps({"opinions": len(rows), "partitions": len(partitions)}), flush=True)


# At least three conventions are in use across eras, so the hyphen is as
# variable as the case:  Mann  -> O-5740.pdf  (upper, hyphen)
#                        Paxton-> kp-0522.pdf (lower, hyphen)
#                        Abbott-> ga0001.pdf  (lower, NO hyphen)
# Probing only case would mark every Abbott-era partition unresolved.
def variants(label):
    nodash = label.replace("-", "")
    return [("asis", label), ("lower", label.lower()), ("upper", label.upper()),
            ("nodash-lower", nodash.lower()), ("nodash-upper", nodash.upper()),
            ("nodash-asis", nodash)]


def probe(year, label):
    for name, variant in variants(label):
        for attempt in range(3):
            time.sleep(DELAY)
            try:
                r = session.get(f"{BASE}/{year}/{variant}.pdf", timeout=60, stream=True)
                code, ctype = r.status_code, (r.headers.get("content-type") or "").split(";")[0]
                r.close()
                if code in (403, 429):
                    time.sleep(30 + attempt * 15)
                    continue
                if code == 200 and "pdf" in ctype:
                    return name
                break
            except Exception:  # noqa: BLE001
                time.sleep(5)
    return None


def cased(name, label):
    return dict(variants(label))[name]


items, unresolved_partitions, probes = [], [], 0
for (ag, year), members in sorted(partitions.items()):
    members.sort(key=lambda r: r["label"])
    # Sample across the partition, not just the head - a convention change
    # mid-year would otherwise be missed.
    picks, seen = [], set()
    for idx in (0, len(members) // 3, 2 * len(members) // 3, len(members) - 1):
        if idx not in seen:
            seen.add(idx)
            picks.append(members[idx])

    votes = defaultdict(int)
    for pick in picks:
        probes += 1
        name = probe(year, pick["label"])
        if name:
            votes[name] += 1
    if not votes:
        unresolved_partitions.append({"ag": ag, "year": year, "opinions": len(members),
                                      "reason": "no casing variant returned a PDF for any sampled opinion"})
        convention = "asis"  # emit anyway; ingester will record misses as anomalies
    else:
        convention = max(votes, key=votes.get)

    for row in members:
        items.append({
            "url": f"{BASE}/{year}/{cased(convention, row['label'])}.pdf",
            "stable": f"{ag}/{year}/{row['label']}",
            "extension": "pdf",
            "metadata": {"attorneyGeneral": ag, "year": year, "opinionLabel": row["label"],
                         "series": row["prefix"].upper(), "number": row["number"],
                         "filenameCase": convention, "caseSource": "partition sample",
                         "sampleVotes": dict(votes)},
        })
    print(json.dumps({"ag": ag, "year": year, "opinions": len(members),
                      "convention": convention, "votes": dict(votes),
                      "emitted": len(items), "probes": probes}), flush=True)

stables = [i["stable"] for i in items]
derivation = {
    "source": "https://www.texasattorneygeneral.gov/opinions",
    "publisher": "Office of the Attorney General of Texas",
    "method": "publisher index inventory + per-partition filename-case sampling",
    "opinions": len(items),
    "partitions": len(partitions),
    "probesUsed": probes,
    "probesAvoided": len(rows) - probes,
    "duplicateStableIds": sorted(set(s for s in stables if stables.count(s) > 1))[:20],
    "unresolvedPartitions": unresolved_partitions,
}
with open(OUT, "w", encoding="utf-8") as fh:
    json.dump({"derivation": derivation, "items": items}, fh)
print(json.dumps({"completed": True, **{k: derivation[k] for k in
                                        ("opinions", "partitions", "probesUsed", "probesAvoided")},
                  "unresolvedPartitions": len(unresolved_partitions),
                  "duplicates": len(derivation["duplicateStableIds"])}), flush=True)
