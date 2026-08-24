"""Capture Texas executive orders with headless rendering.

gov.texas.gov serves its news/EO listing via JavaScript, so a plain HTTP fetch
returns navigation only.  Robots on that host: named AI crawlers blocked, but a
permissive `User-agent: *` group that disallows only /Apps/ - we are not a named
agent and /news/ and /uploads/ are not disallowed.
"""

import json
import re
import time

from playwright.sync_api import sync_playwright

UA = "GetechLegalBot/1.0 (legal-research corpus of public-domain state law; contact: net@aa.ag)"
CANDIDATES = [
    "https://gov.texas.gov/news/category/executive-order",
    "https://gov.texas.gov/organization/orders",
    "https://gov.texas.gov/news",
]

found = {}
seen_requests = []

with sync_playwright() as p:
    browser = p.chromium.launch(args=["--no-sandbox"])
    ctx = browser.new_context(user_agent=UA, viewport={"width": 1400, "height": 1200})
    page = ctx.new_page()
    page.on("request", lambda r: seen_requests.append(r.url))

    for url in CANDIDATES:
        try:
            page.goto(url, wait_until="domcontentloaded", timeout=90000)
        except Exception as exc:  # noqa: BLE001
            print(json.dumps({"url": url, "err": str(exc)[:90]}))
            continue
        prev = ""
        for _ in range(10):
            time.sleep(3)
            txt = page.inner_text("body")
            if txt and txt == prev:
                break
            prev = txt
        html = page.content()
        eo_links = sorted(set(re.findall(r'href="([^"]*(?:executive-order|/uploads/[^"]*[Ee][Oo][^"]*)[^"]*)"', html)))
        pdfs = sorted(set(re.findall(r'href="([^"]*\.pdf)"', html)))
        ga = sorted(set(re.findall(r"GA-\d+", txt)))
        print(json.dumps({"url": url.replace("https://gov.texas.gov", ""), "textlen": len(txt),
                          "eo_links": len(eo_links), "pdfs": len(pdfs), "GA_refs": ga[:12],
                          "sample": eo_links[:8]}))
        for link in eo_links:
            found[link] = url

    print(json.dumps({"total_eo_links": len(found)}))
    for link in sorted(found)[:40]:
        print("   ", link)
    browser.close()

print()
print("=== non-gov.texas.gov hosts contacted ===")
hosts = sorted(set(re.sub(r"^(https?://[^/]+).*", r"\1", u) for u in seen_requests))
for h in hosts:
    print("  ", h)
