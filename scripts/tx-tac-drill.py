"""Drill into the TAC portal with headless and find out what a RULE resolves to.

If drilling ends at a plain document URL, the whole corpus can be fetched
cheaply over HTTP.  If it only ever mutates SAIL state in place, then crawling
the TAC means one browser interaction per rule, which does not scale, and
Cornell LII becomes the pragmatic source.
"""

import json
import re
import time

from playwright.sync_api import sync_playwright

UA = "GetechLegalBot/1.0 (legal-research corpus of public-domain state law; contact: net@aa.ag)"
START = "https://texas-sos.appianportalsgov.com/rules-and-meetings?interface=VIEW_TAC"

seen = []


def settle(page, needle=None, tries=10):
    for _ in range(tries):
        time.sleep(3)
        txt = page.inner_text("body")
        if needle is None or needle.upper() in txt.upper():
            return txt
    return page.inner_text("body")


with sync_playwright() as p:
    browser = p.chromium.launch(args=["--no-sandbox"])
    ctx = browser.new_context(user_agent=UA, viewport={"width": 1400, "height": 900})
    page = ctx.new_page()
    page.on("request", lambda r: seen.append((r.method, r.url)))
    page.on("download", lambda d: seen.append(("DOWNLOAD", d.url)))

    page.goto(START, wait_until="domcontentloaded", timeout=90000)
    settle(page, "TITLE")
    print(json.dumps({"step": "landing", "url": page.url}))

    trail = []
    for depth in range(4):
        links = page.get_by_role("link")
        n = links.count()
        labels = []
        for i in range(min(n, 80)):
            try:
                t = links.nth(i).inner_text().strip().replace("\n", " ")
                if t:
                    labels.append((i, t))
            except Exception:  # noqa: BLE001
                pass
        print(json.dumps({"depth": depth, "links": n, "labels": [l for _, l in labels[:14]]}))

        pick = None
        for i, t in labels:
            up = t.upper()
            if up.startswith(("HOME", "SKIP", "RULES &", "VIEW TAC")):
                continue
            pick = (i, t)
            break
        if pick is None:
            print(json.dumps({"depth": depth, "note": "nothing to drill"}))
            break
        trail.append(pick[1])
        try:
            links.nth(pick[0]).click(timeout=20000)
        except Exception as exc:  # noqa: BLE001
            print(json.dumps({"depth": depth, "clickErr": str(exc)[:90]}))
            break
        txt = settle(page)
        print(json.dumps({"depth": depth, "clicked": pick[1][:60], "url": page.url,
                          "textlen": len(txt), "head": txt[:260]}))

    print(json.dumps({"trail": trail, "final_url": page.url}))
    browser.close()

print()
print("=== hosts ===")
hosts = {}
for m, u in seen:
    h = re.sub(r"^(https?://[^/]+).*", r"\1", u)
    hosts[h] = hosts.get(h, 0) + 1
for h, c in sorted(hosts.items(), key=lambda x: -x[1]):
    print(f"  {c:>4}  {h}")

print()
print("=== document-ish / non-UI requests ===")
docs = [(m, u) for m, u in seen if re.search(r"(\.pdf|\.docx?|/download|/file|/export|/document|/attachment)", u, re.I)]
for m, u in docs[:20]:
    print(f"  {m} {u[:160]}")
print("  none" if not docs else "")
