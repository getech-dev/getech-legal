"""Locate the Texas statutes file-server host from the SPA bundle.

statutes.capitol.texas.gov is an Angular app whose document downloads are built
as FileServerPath + "/{code}/{fmt}/{chapter}{ext}".  Every same-origin path
falls through to the 250,874-byte SPA shell, so the host has to come out of the
bundle rather than from guessing URLs.
"""

import json
import re
import sys

from curl_cffi import requests

HOME = "https://statutes.capitol.texas.gov/"
session = requests.Session(impersonate="chrome")

home = session.get(HOME, timeout=60).text
chunks = sorted(set(re.findall(r"([A-Za-z0-9\-]*chunk-[A-Z0-9]+\.js|main-[A-Z0-9]+\.js)", home)))
print(json.dumps({"chunks": len(chunks)}))

all_urls = set()
context = []
for name in chunks:
    js = session.get(HOME + name, timeout=90, headers={"Accept": "*/*"}).text
    if "javascript" not in name and len(js) < 100:
        continue
    for m in re.finditer(r"https?://[^\s\"'`\\)]{6,120}", js):
        all_urls.add(m.group(0))
    for m in re.finditer(r"FileServerPath|TCASCore|fileServer", js):
        context.append((name, js[max(0, m.start() - 400): m.start() + 400]))

print("=== absolute URLs in bundle ===")
for u in sorted(all_urls):
    print("   ", u)

print("=== FileServerPath / TCASCore context ===")
seen = set()
for name, seg in context:
    key = seg[:120]
    if key in seen:
        continue
    seen.add(key)
    print(f"--- {name}\n    {seg}\n")
    if len(seen) > 12:
        break
