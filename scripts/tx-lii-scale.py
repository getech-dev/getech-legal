"""Measure the real scale of the TAC on Cornell LII.

Crawl-delay is 10s, so page COUNT decides whether this is an 8-hour job or an
80-hour one.  The question that matters: does a chapter page carry its rules'
TEXT, or only links to per-section pages?
"""

import json
import re
import time
from urllib.parse import urljoin

import requests

UA = "GetechLegalBot/1.0 (legal-research corpus of public-domain state law; contact: net@aa.ag)"
session = requests.Session()
session.headers.update({"User-Agent": UA, "Accept": "*/*"})
DELAY = 10  # honour LII's published Crawl-delay even while probing


def get(url):
    time.sleep(DELAY)
    return session.get(url, timeout=60)


def children(url, html):
    return sorted(set(urljoin(url, x) for x in re.findall(r'href=["\']([^"\']+)', html, re.I)
                      if "/regulations/texas/" in x))


def text_of(html):
    body = re.sub(r"(?is)<script.*?</script>", "", html)
    body = re.sub(r"(?is)<style.*?</style>", "", body)
    t = re.sub(r"<[^>]+>", " ", body)
    return re.sub(r"\s+", " ", t).strip()


url = "https://www.law.cornell.edu/regulations/texas/title-1"
depth = 0
while depth < 5:
    r = get(url)
    html = r.text
    kids = children(url, html)
    deeper = [k for k in kids if k.count("/") > url.count("/")]
    t = text_of(html)
    print(json.dumps({"depth": depth, "url": url.replace("https://www.law.cornell.edu", ""),
                      "status": r.status_code, "bytes": len(r.content),
                      "child_links": len(deeper), "textlen": len(t),
                      "sample_children": [k.replace("https://www.law.cornell.edu/regulations/texas/", "") for k in deeper[:6]]}))
    # Does this page already contain rule text (a long body plus section marks)?
    sections = len(re.findall(r"§\s*\d+\.\d+", t))
    print(json.dumps({"depth": depth, "section_marks": sections, "text_head": t[:300]}))
    if not deeper:
        break
    url = deeper[0]
    depth += 1
