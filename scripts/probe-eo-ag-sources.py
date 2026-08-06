"""Reachability + shape probe for executive-order and AG-opinion sources.

Run per state before building an ingester.  Reports the shell-trap tell
(identical Content-Length across unrelated paths), whether the page yields real
document links, and whether an active bot-challenge is present (hard line - do
not defeat, report as blocked).

Usage:  probe-eo-ag-sources.py [state ...]      default: de tx
"""

import json
import re
import sys
from urllib.parse import urljoin

from curl_cffi import requests

session = requests.Session(impersonate="chrome")

SOURCES = {
    "de": {
        "executive-order": [
            "https://governor.delaware.gov/executive-orders/",
            "https://governor.delaware.gov/executive-orders-2/",
            "https://delcode.delaware.gov/",
        ],
        "attorney-general-opinion": [
            "https://attorneygeneral.delaware.gov/opinions/",
            "https://attorneygeneral.delaware.gov/",
        ],
    },
    "tx": {
        "executive-order": [
            "https://gov.texas.gov/executive-orders",
            "https://gov.texas.gov/news/executive-orders",
        ],
        "attorney-general-opinion": [
            "https://www.texasattorneygeneral.gov/opinions",
            "https://www.texasattorneygeneral.gov/opinions/opinions",
            "https://www.texasattorneygeneral.gov/opinion/attorney-general-opinions",
        ],
    },
}

CHALLENGE = ("just a moment", "cf-browser-verification", "attention required",
             "checking your browser", "captcha", "cf-challenge")


def probe(state, corpus, url, shell_sizes):
    try:
        r = session.get(url, timeout=60, allow_redirects=True)
    except Exception as exc:  # noqa: BLE001
        print(json.dumps({"state": state, "corpus": corpus, "url": url, "err": str(exc)[:80]}))
        return
    html = r.text if "html" in (r.headers.get("content-type") or "") else ""
    low = html.lower()
    challenged = any(tok in low for tok in CHALLENGE)
    links = [urljoin(url, x) for x in re.findall(r'href=["\']([^"\']+)', html, re.I)]
    pdfs = sorted(set(x for x in links if x.lower().split("?")[0].endswith(".pdf")))
    # documents often sit behind a numbered detail page rather than a direct PDF
    numbered = sorted(set(x for x in links if re.search(r"(executive-order|opinion|/eo|-eo-|/op-|kp-|gа-)", x, re.I)))
    title = (re.findall(r"<title>(.*?)</title>", html, re.S) or [""])[0].strip()[:70]
    shell_sizes.setdefault(len(r.content), []).append(url)
    print(json.dumps({
        "state": state, "corpus": corpus, "url": url[:70],
        "status": r.status_code, "bytes": len(r.content), "title": title,
        "bot_challenge": challenged, "pdf_links": len(pdfs), "doc_like_links": len(numbered),
        "sample": (pdfs[:3] or numbered[:5]),
    }))


states = [s.lower() for s in sys.argv[1:]] or ["de", "tx"]
for state in states:
    print(f"===== {state.upper()} =====")
    sizes = {}
    for corpus, urls in SOURCES.get(state, {}).items():
        for url in urls:
            probe(state, corpus, url, sizes)
    dupes = {n: u for n, u in sizes.items() if len(u) > 1}
    if dupes:
        print(json.dumps({"SHELL_TRAP_SUSPECT": {str(k): v for k, v in dupes.items()}}))
    print()
