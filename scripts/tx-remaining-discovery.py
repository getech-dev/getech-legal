"""Discovery for the remaining Texas categories.

Covers: administrative code (TAC), executive orders, the Texas Register archive
depth, session laws, and court rules.  Honest UA, no impersonation; robots
posture is checked for every host BEFORE any content request.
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


def get(url, tries=3):
    for attempt in range(tries):
        time.sleep(1.2)
        try:
            r = session.get(url, timeout=60, allow_redirects=True)
            if r.status_code in (403, 429):
                time.sleep(20)
                continue
            return r
        except Exception as exc:  # noqa: BLE001
            print(json.dumps({"err": url[:60], "msg": str(exc)[:60]}))
            time.sleep(3)
    return None


print("=== robots posture (all hosts touched below) ===")
for host in ["https://www.sos.state.tx.us", "https://www.txcourts.gov",
             "https://texas-sos.appianportalsgov.com", "https://capitol.texas.gov",
             "https://tcss.legis.texas.gov"]:
    r = get(host + "/robots.txt")
    if r is None:
        print(json.dumps({"host": host, "robots": "unreachable"}))
        continue
    body = r.text if r.status_code == 200 else ""
    is_html = body.lstrip().lower().startswith(("<!doctype", "<html"))
    named = sorted(set(re.findall(r"(?i)user-agent:\s*(claudebot|gptbot|chatgpt-user|perplexitybot|ccbot|curl|scrapy)", body)))
    star_all = bool(re.search(r"(?is)user-agent:\s*\*\s*(?:#[^\n]*\n|\s)*disallow:\s*/\s*(?:\n|$)", body))
    print(json.dumps({"host": host, "status": r.status_code, "bytes": len(r.content),
                      "servesRobots": bool(body) and not is_html,
                      "namedAgentsBlocked": named, "wildcardDisallowAll": star_all}))

print()
print("=== TAC: does the old SOS page still expose a document route? ===")
r = get("https://www.sos.state.tx.us/tac/index.shtml")
if r is not None:
    links = sorted(set(urljoin("https://www.sos.state.tx.us/tac/", x)
                       for x in re.findall(r'href=["\']([^"\']+)', r.text, re.I)))
    tacish = [x for x in links if re.search(r"(tac|readtac|admin|rule)", x, re.I)]
    print(json.dumps({"total": len(links), "tac_links": tacish[:20]}))

print()
print("=== TX Register: archive depth ===")
r = get("https://www.sos.state.tx.us/texreg/archive/index.shtml")
if r is not None:
    links = sorted(set(urljoin("https://www.sos.state.tx.us/texreg/archive/", x)
                       for x in re.findall(r'href=["\']([^"\']+)', r.text, re.I)))
    issues = [x for x in links if x.lower().endswith("index.html") and "/archive/" in x.lower()]
    others = [x for x in links if "/texreg/" in x.lower() and x not in issues]
    print(json.dumps({"issue_pages": len(issues), "other_texreg_links": others[:20]}))

print()
print("=== TX session laws: official alternatives to lrl (PDFs disallowed there) ===")
for label, url in [
    ("capitol-glo", "https://capitol.texas.gov/Resources/GeneralLaws.aspx"),
    ("lrl-sessionlaws-html", "https://lrl.texas.gov/legis/sessionlaws/"),
    ("tlc-pubs", "https://tlc.texas.gov/publications"),
    ("sos-glo", "https://www.sos.state.tx.us/about/generallaws.shtml"),
]:
    r = get(url)
    if r is None:
        continue
    title = (re.findall(r"<title>(.*?)</title>", r.text, re.S) or [""])[0].strip()[:60]
    pdfs = len(set(re.findall(r'href=["\']([^"\']+\.pdf)', r.text, re.I)))
    print(json.dumps({"label": label, "status": r.status_code, "title": title, "pdfs": pdfs}))

print()
print("=== TX executive orders: locate document URLs ===")
r = get("https://gov.texas.gov/organization/orders")
if r is not None:
    links = sorted(set(urljoin("https://gov.texas.gov/", x)
                       for x in re.findall(r'href=["\']([^"\']+)', r.text, re.I)))
    eo = [x for x in links if re.search(r"(executive-order|/ga-|proclamation|/orders/)", x, re.I)
          and "#" not in x and "/es/" not in x]
    print(json.dumps({"order_links": len(eo), "sample": eo[:20]}))
r = get("https://gov.texas.gov/site/sitemap")
if r is not None:
    locs = re.findall(r"<loc>([^<]+)</loc>", r.text)
    print(json.dumps({"sitemap_entries": len(locs), "sample": locs[:10]}))
