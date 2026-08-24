"""Probe alternate official Texas hosts for statute documents and the other
Texas corpora (Register archive, court rules, session laws).
"""

import json
import re

from curl_cffi import requests

session = requests.Session(impersonate="chrome")


def probe(label, url, accept="*/*"):
    try:
        r = session.get(url, timeout=60, headers={"Accept": accept}, allow_redirects=True)
        body = r.content
        ct = (r.headers.get("content-type") or "").split(";")[0]
        title = ""
        if "html" in ct:
            m = re.findall(r"<title>(.*?)</title>", r.text, re.S)
            title = (m[0].strip()[:70] if m else "")
        print(json.dumps({"label": label, "status": r.status_code, "bytes": len(body), "ct": ct,
                          "magic": body[:5].decode("latin-1", "replace"), "title": title,
                          "final": r.url[:95]}))
        return r
    except Exception as exc:  # noqa: BLE001
        print(json.dumps({"label": label, "err": str(exc)[:80]}))
        return None


print("=== alternate statute hosts ===")
for label, url in [
    ("ftp-legis", "https://ftp.legis.state.tx.us/statutes/"),
    ("ftp-legis-docs", "https://ftp.legis.state.tx.us/statutes/docs/AG/AG.1.htm"),
    ("data-capitol", "https://data.capitol.texas.gov/"),
    ("tlc", "https://tlc.texas.gov/"),
    ("capitol-root", "https://capitol.texas.gov/"),
]:
    probe(label, url)

print()
print("=== Texas Register archive ===")
r = probe("texreg-archive", "https://www.sos.state.tx.us/texreg/archive/index.shtml")
if r is not None and r.status_code == 200:
    links = sorted(set(re.findall(r'href=["\']([^"\']+)', r.text, re.I)))
    year_links = [x for x in links if re.search(r"(19|20)\d\d", x) and "texreg" in x.lower()]
    print(json.dumps({"total_links": len(links), "year_links": len(year_links), "sample": year_links[:12]}))

print()
print("=== Texas court rules ===")
r = probe("txcourts-rules", "https://www.txcourts.gov/rules-forms/rules-standards/")
if r is not None and r.status_code == 200:
    pdfs = sorted(set(re.findall(r'href=["\']([^"\']+\.pdf)', r.text, re.I)))
    print(json.dumps({"pdf_count": len(pdfs), "sample": pdfs[:12]}))

print()
print("=== Texas session laws (LRL) ===")
for label, url in [
    ("lrl-home", "https://lrl.texas.gov/legis/sessionLaws/"),
    ("lrl-index", "https://lrl.texas.gov/sessionLaws/index.cfm"),
    ("lrl-root", "https://lrl.texas.gov/"),
]:
    probe(label, url)
