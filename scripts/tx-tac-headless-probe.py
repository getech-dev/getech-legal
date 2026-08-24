"""Headless probe of the Texas TAC Appian portal.

Goal is NOT to crawl via the browser - that would be thousands of stateful SAIL
interactions.  Goal is to find whether drilling into a rule ever resolves to a
plain document URL (as the statutes site did with tcss.legis.texas.gov), which
could then be fetched cheaply with an honest HTTP client.

Records every network request so a file host, if one exists, cannot hide.
"""

import json
import re
import sys

from playwright.sync_api import sync_playwright

UA = "GetechLegalBot/1.0 (legal-research corpus of public-domain state law; contact: net@aa.ag)"
START = "https://texas-sos.appianportalsgov.com/rules-and-meetings?interface=VIEW_TAC"
requests_seen = []


def run():
    with sync_playwright() as p:
        browser = p.chromium.launch(args=["--no-sandbox"])
        ctx = browser.new_context(user_agent=UA)
        page = ctx.new_page()
        page.on("request", lambda r: requests_seen.append((r.method, r.url)))
        page.goto(START, wait_until="networkidle", timeout=90000)
        print(json.dumps({"step": "landing", "title": page.title()}))

        # Drill: Title 1 -> first chapter -> first rule, capturing text at each level.
        for depth, label in enumerate(["title", "chapter", "rule"]):
            links = page.get_by_role("link")
            n = links.count()
            texts = []
            for i in range(min(n, 60)):
                try:
                    t = links.nth(i).inner_text().strip()
                    if t:
                        texts.append(t)
                except Exception:  # noqa: BLE001
                    pass
            print(json.dumps({"step": label, "links": n, "sample": texts[:12]}))

            target = None
            for i in range(min(n, 60)):
                try:
                    t = links.nth(i).inner_text().strip()
                except Exception:  # noqa: BLE001
                    continue
                if depth == 0 and "ADMINISTRATION" in t.upper():
                    target = links.nth(i); break
                if depth > 0 and t and not t.upper().startswith(("HOME", "SKIP", "RULES &")):
                    target = links.nth(i); break
            if target is None:
                print(json.dumps({"step": label, "note": "no drill target"}))
                break
            try:
                target.click(timeout=20000)
                page.wait_for_load_state("networkidle", timeout=60000)
            except Exception as exc:  # noqa: BLE001
                print(json.dumps({"step": label, "clickError": str(exc)[:100]}))
                break

        body = page.inner_text("body")[:1500]
        print(json.dumps({"final_url": page.url, "text": body}))
        browser.close()


run()

print()
print("=== distinct hosts contacted ===")
hosts = {}
for method, url in requests_seen:
    h = re.sub(r"^(https?://[^/]+).*", r"\1", url)
    hosts.setdefault(h, 0)
    hosts[h] += 1
for h, c in sorted(hosts.items(), key=lambda x: -x[1]):
    print(f"  {c:>4}  {h}")

print()
print("=== document-ish requests (pdf/doc/download/file/export) ===")
docs = [(m, u) for m, u in requests_seen
        if re.search(r"(\.pdf|\.docx?|/download|/file|/export|/document)", u, re.I)]
for m, u in docs[:25]:
    print(f"  {m} {u[:150]}")
if not docs:
    print("  none")
