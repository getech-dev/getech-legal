"""Round 2 on Texas: find the statutes file-server path via robots/sitemap, and
enumerate the corpora that are not blocked (Register archive, court rules).
"""

import json
import re
from urllib.parse import urljoin

from curl_cffi import requests

session = requests.Session(impersonate="chrome")
SHELL = 250874


def get(url, accept="*/*"):
    return session.get(url, timeout=90, headers={"Accept": accept}, allow_redirects=True)


print("=== statutes.capitol.texas.gov: robots / sitemap / well-known ===")
for path in ["/robots.txt", "/sitemap.xml", "/sitemap_index.xml", "/.well-known/security.txt"]:
    try:
        r = get("https://statutes.capitol.texas.gov" + path)
        n = len(r.content)
        print(json.dumps({"path": path, "status": r.status_code, "bytes": n,
                          "shell": n == SHELL,
                          "body": r.text[:600] if n != SHELL and r.status_code == 200 else ""}))
    except Exception as exc:  # noqa: BLE001
        print(json.dumps({"path": path, "err": str(exc)[:70]}))

print()
print("=== Texas Register archive: full issue inventory ===")
base = "https://www.sos.state.tx.us/texreg/archive/index.shtml"
r = get(base)
links = [urljoin(base, x) for x in re.findall(r'href=["\']([^"\']+)', r.text, re.I)]
issues = sorted(set(x for x in links if "/texreg/archive/" in x.lower() and x.lower().endswith("index.html")))
print(json.dumps({"issue_index_links": len(issues), "first": issues[:3], "last": issues[-3:]}))

# Does the page link to earlier years, or is this only the current year?
year_pages = sorted(set(x for x in links if "/texreg/" in x.lower() and "archive" in x.lower()
                        and not x.lower().endswith("index.html")))
print(json.dumps({"other_archive_links": year_pages[:15]}))
years = sorted(set(re.findall(r"(19|20)\d\d", " ".join(issues))))
allyears = sorted(set(re.findall(r"((?:19|20)\d\d)", " ".join(issues))))
print(json.dumps({"years_present_in_issue_urls": allyears}))

print()
print("=== Texas court rules: statewide rule PDFs ===")
cr = "https://www.txcourts.gov/rules-forms/rules-standards/"
r = get(cr)
pdfs = sorted(set(urljoin(cr, x) for x in re.findall(r'href=["\']([^"\']+\.pdf)', r.text, re.I)))
print(json.dumps({"pdf_count": len(pdfs)}))
for p in pdfs:
    print("   ", p)
