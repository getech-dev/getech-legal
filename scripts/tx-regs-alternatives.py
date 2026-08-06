"""Look for an official alternative route to Texas regulations, and measure the
Texas Register archive depth.

The SOS TAC viewer now exists only inside an Appian portal whose /_/ui endpoint
returns a SAIL UI descriptor and rejects non-Appian clients, so the codified TAC
is not reachable with an HTTP client.  The Texas Register is the official
publication of rule proposals and adoptions and IS reachable.
"""

import json
import re
import time
from urllib.parse import urljoin

import requests

CONTACT = "net@aa.ag"
UA = f"GetechLegalBot/1.0 (legal-research corpus of public-domain state law; contact: {CONTACT})"
session = requests.Session()
session.headers.update({"User-Agent": UA, "Accept": "*/*"})


def get(url, tries=2):
    for _ in range(tries):
        time.sleep(1.0)
        try:
            r = session.get(url, timeout=60, allow_redirects=True)
            if r.status_code in (403, 429):
                time.sleep(15)
                continue
            return r
        except Exception as exc:  # noqa: BLE001
            print(json.dumps({"err": url[:60], "msg": str(exc)[:50]}))
    return None


print("=== Texas open-data portal: any TAC dataset? ===")
for label, url in [
    ("data-texas", "https://data.texas.gov/"),
    ("data-texas-api", "https://data.texas.gov/api/catalog/v1?q=administrative%20code&limit=10"),
    ("open-records", "https://www.sos.state.tx.us/open/index.shtml"),
]:
    r = get(url)
    if r is None:
        continue
    ctype = (r.headers.get("content-type") or "").split(";")[0]
    out = {"label": label, "status": r.status_code, "ct": ctype, "bytes": len(r.content)}
    if "json" in ctype:
        try:
            j = r.json()
            results = j.get("results", [])
            out["datasets"] = len(results)
            out["names"] = [x.get("resource", {}).get("name", "")[:60] for x in results[:8]]
        except Exception:  # noqa: BLE001
            pass
    print(json.dumps(out))

print()
print("=== Texas Register archive: how deep does it go? ===")
base = "https://www.sos.state.tx.us/texreg/archive/index.shtml"
r = get(base)
issues = []
if r is not None:
    issues = sorted(set(urljoin(base, x) for x in re.findall(r'href=["\']([^"\']+)', r.text, re.I)
                        if "/archive/" in x.lower() and x.lower().endswith("index.html")))
print(json.dumps({"issues_listed": len(issues), "first": issues[:2], "last": issues[-2:]}))

# Probe older years directly - the index may only show a rolling window.
print()
print("=== probing older Register issues by URL pattern ===")
for probe in ["January52024", "January62023", "January72022", "January12021",
              "January32020", "January42019", "January52018", "January62017"]:
    u = f"https://www.sos.state.tx.us/texreg/archive/{probe}/index.html"
    r = get(u, tries=1)
    if r is None:
        continue
    print(json.dumps({"issue": probe, "status": r.status_code, "bytes": len(r.content)}))

print()
print("=== what does one Register issue contain? ===")
if issues:
    r = get(issues[0])
    if r is not None:
        links = sorted(set(urljoin(issues[0], x) for x in re.findall(r'href=["\']([^"\']+)', r.text, re.I)))
        html = [x for x in links if "/archive/" in x.lower() and x.lower().endswith(".html")]
        pdfs = [x for x in links if x.lower().endswith(".pdf")]
        print(json.dumps({"issue": issues[0][-30:], "section_pages": len(html), "pdfs": len(pdfs),
                          "sample": [x.rsplit("/", 1)[-1] for x in html[:12]]}))
