"""Verify the source-research session's TX claims before building on them.

Checks: (1) the TX EO index path, (2) what texasattorneygeneral.gov robots.txt
actually says about crawl-delay and named agents, (3) the TX AG opinion pattern
and its 404 trap.
"""

import json
import re
from urllib.parse import urljoin

from curl_cffi import requests

session = requests.Session(impersonate="chrome")


def get(url):
    try:
        return session.get(url, timeout=60, allow_redirects=True)
    except Exception as exc:  # noqa: BLE001
        print(json.dumps({"url": url, "err": str(exc)[:80]}))
        return None


print("=== 1. TX EO index: /organization/orders ===")
u = "https://gov.texas.gov/organization/orders"
r = get(u)
if r is not None:
    title = (re.findall(r"<title>(.*?)</title>", r.text, re.S) or [""])[0].strip()[:70]
    L = [urljoin(u, x) for x in re.findall(r'href=["\']([^"\']+)', r.text, re.I)]
    eo = sorted(set(x for x in L if re.search(r"(executive-order|/ga-\d+|order)", x, re.I)
                    and "#" not in x and "/es/" not in x))
    pdfs = sorted(set(x for x in L if x.lower().endswith(".pdf")))
    print(json.dumps({"status": r.status_code, "bytes": len(r.content), "title": title,
                      "order_like_links": len(eo), "pdfs": len(pdfs),
                      "sample": eo[:10], "pdf_sample": pdfs[:5]}))

print()
print("=== 2. robots.txt on both TX hosts (verbatim, truncated) ===")
for host in ["https://www.texasattorneygeneral.gov", "https://gov.texas.gov",
             "https://statutes.capitol.texas.gov"]:
    r = get(host + "/robots.txt")
    if r is None:
        continue
    body = r.text if r.status_code == 200 else ""
    print(f"--- {host}/robots.txt  status={r.status_code} bytes={len(r.content)}")
    if body and len(body) < 100000:
        # show crawl-delay and any named-agent directives
        interesting = [ln for ln in body.splitlines()
                       if re.search(r"(crawl-delay|user-agent|disallow:\s*/\s*$|claude|gpt|bot)", ln, re.I)]
        for ln in interesting[:40]:
            print("   ", ln.strip())
        if not interesting:
            print("    (no user-agent/crawl-delay/disallow-all lines)")

print()
print("=== 3. TX AG opinion pattern + 404 trap ===")
for name in ["kp-0470", "kp-0522", "kp-9999", "ga-0500"]:
    year = "2026" if name in ("kp-0522",) else "2025"
    for y in ({year, "2024", "2006"} if name.startswith("ga") else {year}):
        u = f"https://www.texasattorneygeneral.gov/sites/default/files/opinion-files/opinion/{y}/{name}.pdf"
        r = get(u)
        if r is None:
            continue
        print(json.dumps({"file": f"{y}/{name}", "status": r.status_code, "bytes": len(r.content),
                          "magic": r.content[:5].decode("latin-1", "replace")}))
