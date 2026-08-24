"""Texas discovery under the robots.txt `User-agent: *` policy.

Both TX hosts block ~20 named crawlers (ClaudeBot, GPTBot, curl, Scrapy, ...)
and then leave a PERMISSIVE wildcard group.  We are none of the named agents, so
the wildcard rules govern.  This module therefore:

  * identifies honestly with its own UA and a contact address - NO browser
    impersonation, because presenting as Chrome would be the circumvention we
    are deliberately not doing;
  * obeys the wildcard Disallow list.  On texasattorneygeneral.gov that
    includes `/*?page=`, so paginated listings are OFF LIMITS and enumeration
    must come from the sitemap or the numbered opinion series;
  * paces conservatively.  The only Crawl-delay in either file (40s) belongs to
    the allowed CludoBot group, not to us, so it is not ours to claim - but
    slow is still correct.
"""

import json
import re
import sys
import time
from urllib.parse import urljoin

import requests  # plain requests: honest client, no TLS/browser impersonation

CONTACT = "net@aa.ag"
UA = f"GetechLegalBot/1.0 (legal-research corpus of public-domain state law; contact: {CONTACT})"
DELAY = float(sys.argv[1]) if len(sys.argv) > 1 else 3.0

session = requests.Session()
session.headers.update({"User-Agent": UA, "Accept": "*/*"})

# Wildcard-group Disallow prefixes we must not touch.
FORBIDDEN = {
    "www.texasattorneygeneral.gov": ["/core/", "/profiles/", "/admin/", "/comment/reply/",
                                     "/filter/tips", "/node/add/", "/search/", "/user/",
                                     "/node/", "/es/node/", "/README.txt", "/web.config",
                                     "/index.php/"],
    "gov.texas.gov": ["/Apps/"],
}
FORBIDDEN_QUERY = ["?page=", "&page=", "?search-header="]


def allowed(url):
    host = re.sub(r"^https?://([^/]+).*", r"\1", url)
    path = re.sub(r"^https?://[^/]+", "", url)
    if any(q in url for q in FORBIDDEN_QUERY):
        return False
    return not any(path.startswith(p) for p in FORBIDDEN.get(host, []))


def get(url, tries=4):
    if not allowed(url):
        print(json.dumps({"SKIPPED_BY_ROBOTS": url}))
        return None
    for attempt in range(tries):
        time.sleep(DELAY)
        try:
            r = session.get(url, timeout=60, allow_redirects=True)
            if r.status_code == 200:
                return r
            if r.status_code == 404:
                return None
            if r.status_code in (403, 429):
                print(json.dumps({"throttled": url, "status": r.status_code, "attempt": attempt + 1}))
                time.sleep(30 + attempt * 15)
                continue
            return None
        except Exception as exc:  # noqa: BLE001
            print(json.dumps({"err": url[:70], "msg": str(exc)[:60]}))
            time.sleep(5)
    return None


print("=== honest-UA access test (no impersonation) ===")
for label, url in [
    ("ag-opinion-pdf", "https://www.texasattorneygeneral.gov/sites/default/files/opinion-files/opinion/2026/kp-0522.pdf"),
    ("ag-opinions-index", "https://www.texasattorneygeneral.gov/opinions"),
    ("gov-sitemap", "https://gov.texas.gov/site/sitemap"),
    ("gov-orders", "https://gov.texas.gov/organization/orders"),
]:
    r = get(url)
    if r is None:
        print(json.dumps({"label": label, "result": "no 200"}))
        continue
    ct = (r.headers.get("content-type") or "").split(";")[0]
    print(json.dumps({"label": label, "status": r.status_code, "bytes": len(r.content),
                      "ct": ct, "magic": r.content[:5].decode("latin-1", "replace")}))

print()
print("=== TX AG: find a non-paginated opinion index ===")
r = get("https://www.texasattorneygeneral.gov/opinions")
if r is not None:
    L = sorted(set(urljoin("https://www.texasattorneygeneral.gov/opinions", x)
                   for x in re.findall(r'href=["\']([^"\']+)', r.text, re.I)))
    op_idx = [x for x in L if re.search(r"opinion", x, re.I) and "?page=" not in x]
    pdfs = [x for x in L if "opinion-files" in x]
    print(json.dumps({"opinion_links": len(op_idx), "pdfs": len(pdfs), "sample_idx": op_idx[:14]}))

print()
print("=== gov.texas.gov sitemap ===")
r = get("https://gov.texas.gov/site/sitemap")
if r is not None:
    L = sorted(set(urljoin("https://gov.texas.gov/", x)
                   for x in re.findall(r'href=["\']([^"\']+)', r.text, re.I)))
    orders = [x for x in L if re.search(r"(order|proclamation|disaster)", x, re.I)]
    print(json.dumps({"total_links": len(L), "order_like": len(orders), "sample": orders[:15]}))
