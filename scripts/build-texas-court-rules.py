"""Build and verify the Texas statewide court-rules manifest.

Source: https://www.txcourts.gov/rules-forms/rules-standards/ - the Judicial
Branch's official rules and standards page.  Honest UA, no impersonation.
"""

import json
import re
import time
from urllib.parse import urljoin

import requests

CONTACT = "net@aa.ag"
UA = f"GetechLegalBot/1.0 (legal-research corpus of public-domain state law; contact: {CONTACT})"
BASE = "https://www.txcourts.gov/rules-forms/rules-standards/"
OUT = "/tmp/tx-court-rules.json"

session = requests.Session()
session.headers.update({"User-Agent": UA, "Accept": "*/*"})

print("--- robots.txt (verbatim) ---")
r = session.get("https://www.txcourts.gov/robots.txt", timeout=45)
print(r.text[:1200])

time.sleep(1)
page = session.get(BASE, timeout=60)
pdfs = sorted(set(urljoin(BASE, m) for m in re.findall(r'href=["\']([^"\']+\.pdf)', page.text, re.I)))

items = []
for url in pdfs:
    name = url.rsplit("/", 1)[-1]
    slug = re.sub(r"[^a-z0-9]+", "-", name.rsplit(".", 1)[0].lower()).strip("-")
    items.append({"url": url, "stable": f"rule/{slug}", "extension": "pdf",
                  "metadata": {"fileName": name, "index": BASE}})

stables = [i["stable"] for i in items]
dupes = sorted(set(s for s in stables if stables.count(s) > 1))
print(json.dumps({"pdfs": len(items), "unique": len(set(stables)), "duplicates": dupes}))

ok, total, bad = 0, 0, []
for item in items:
    time.sleep(0.6)
    try:
        r = session.get(item["url"], timeout=90, stream=True)
        ctype = (r.headers.get("content-type") or "").split(";")[0]
        length = int(r.headers.get("content-length") or 0)
        r.close()
        if r.status_code == 200 and "pdf" in ctype:
            ok += 1
            total += length
        else:
            bad.append((item["stable"], r.status_code, ctype))
    except Exception as exc:  # noqa: BLE001
        bad.append((item["stable"], "ERR", str(exc)[:50]))

with open(OUT, "w", encoding="utf-8") as fh:
    json.dump(items, fh)

print(json.dumps({"verified": ok, "of": len(items), "bytes": total, "bad": bad, "out": OUT}))
for item in items:
    print("   ", item["stable"])
