"""Round 2: find the full historical inventory for DE/TX executive orders and
AG opinions, and locate the Texas EO index (the obvious paths 404).

Note on the round-1 'bot_challenge' flag for governor.delaware.gov: that keyword
match is a FALSE POSITIVE - the page returns 200 with real EO PDFs.  Only treat
a challenge as real when the response is a challenge page (small body, no
content), not when a keyword appears somewhere in a full page.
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
        print(json.dumps({"url": url, "err": str(exc)[:70]}))
        return None


def links_of(r, base):
    if r is None or r.status_code != 200:
        return []
    return [urljoin(base, x) for x in re.findall(r'href=["\']([^"\']+)', r.text, re.I)]


print("=== DE executive orders: governor archive structure ===")
u = "https://governor.delaware.gov/executive-orders/"
r = get(u)
L = links_of(r, u)
eo_pdfs = sorted(set(x for x in L if x.lower().endswith(".pdf")))
gov_links = sorted(set(x for x in L if "governor" in x.lower() and
                       re.search(r"(carney|markell|minner|castle|previous|archive|former)", x, re.I)))
print(json.dumps({"eo_pdfs_on_page": len(eo_pdfs), "sample": eo_pdfs[:5]}))
print(json.dumps({"prior_governor_links": gov_links[:12]}))
# Delaware runs each governor on its own WordPress site id (sites/219 = Meyer)
site_ids = sorted(set(re.findall(r"/sites/(\d+)/", " ".join(L))))
print(json.dumps({"wp_site_ids_seen": site_ids}))

print()
print("=== DE AG opinions: pagination depth ===")
base = "https://attorneygeneral.delaware.gov/opinions/"
r = get(base)
L = links_of(r, base)
page_links = sorted(set(x for x in L if re.search(r"/opinions/page/\d+", x)))
op_links = sorted(set(x for x in L if re.search(r"/\d{4}/\d{2}/\d{2}/", x)))
print(json.dumps({"opinion_links_page1": len(op_links), "pagination_links": page_links[:10]}))
nums = re.findall(r"/(\d{2})-(ib|op)(\d+)", " ".join(op_links), re.I)
print(json.dumps({"numbering_sample": nums[:8]}))

print()
print("=== TX executive orders: locate the index ===")
for cand in [
    "https://gov.texas.gov/organization/executive-orders",
    "https://gov.texas.gov/news/category/executive-order",
    "https://gov.texas.gov/newsroom/executive-orders",
    "https://gov.texas.gov/organization/general-counsel/executive-orders",
    "https://gov.texas.gov/",
]:
    r = get(cand)
    if r is None:
        continue
    title = (re.findall(r"<title>(.*?)</title>", r.text, re.S) or [""])[0].strip()[:60]
    L = links_of(r, cand)
    eo = sorted(set(x for x in L if re.search(r"executive[-_ ]?order", x, re.I)))
    print(json.dumps({"url": cand[:60], "status": r.status_code, "title": title,
                      "eo_links": len(eo), "sample": eo[:6]}))

print()
print("=== TX AG opinions: numbered-series shape ===")
base = "https://www.texasattorneygeneral.gov/opinions"
r = get(base)
L = links_of(r, base)
pdfs = sorted(set(x for x in L if "opinion-files" in x and x.lower().endswith(".pdf")))
print(json.dumps({"pdfs_on_page1": len(pdfs), "sample": pdfs[:4]}))
years = sorted(set(re.findall(r"/opinion/(\d{4})/", " ".join(pdfs))))
prefixes = sorted(set(re.findall(r"/(\w{1,3})-\d+\.pdf", " ".join(pdfs), re.I)))
print(json.dumps({"years": years, "prefixes": prefixes}))
# is there an archive/index listing all opinions by AG prefix?
idx = sorted(set(x for x in L if re.search(r"(opinion).*(archive|by-|list|index)", x, re.I)))
print(json.dumps({"index_candidates": idx[:10]}))
