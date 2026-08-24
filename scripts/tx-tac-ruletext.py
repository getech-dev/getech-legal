"""Decide the TAC strategy: is rule TEXT capturable per subchapter page?

Addressable down to subchapter. If clicking a rule renders its text within the
same page, a subchapter page can yield all its rules in one load (fast enough to
be viable). If not, the TAC needs ~30k individual stateful interactions and
Cornell LII becomes the pragmatic text source with the official portal used only
to derive the authoritative inventory for completeness proof.
"""

import json
import re
import time

from playwright.sync_api import sync_playwright

UA = "GetechLegalBot/1.0 (legal-research corpus of public-domain state law; contact: net@aa.ag)"
SUB = ("https://texas-sos.appianportalsgov.com/rules-and-meetings"
       "?chapter=3&interface=VIEW_TAC&part=1&subchapter=A&title=1")

with sync_playwright() as p:
    browser = p.chromium.launch(args=["--no-sandbox"])
    page = browser.new_context(user_agent=UA, viewport={"width": 1400, "height": 1200}).new_page()

    def settle(tries=8):
        prev = ""
        for _ in range(tries):
            time.sleep(2.5)
            t = page.inner_text("body")
            if t and t == prev:
                return t
            prev = t
        return prev

    page.goto(SUB, wait_until="domcontentloaded", timeout=90000)
    before = settle()
    print(json.dumps({"subchapter_textlen": len(before), "text": before[:600]}))

    # Click the first rule link (a section symbol or its title) and see if text lands.
    links = page.get_by_role("link")
    n = links.count()
    target = None
    for i in range(min(n, 90)):
        try:
            t = links.nth(i).inner_text().strip()
        except Exception:  # noqa: BLE001
            continue
        if re.match(r"^§\s*[\d.]+$", t) or t == "Applicability":
            target = (i, t)
            break
    print(json.dumps({"rule_link": target[1] if target else None, "total_links": n}))

    if target:
        links.nth(target[0]).click(timeout=20000)
        after = settle()
        grew = len(after) - len(before)
        print(json.dumps({"after_textlen": len(after), "delta": grew, "url": page.url}))
        print(json.dumps({"after_text": after[:1200]}))

    browser.close()
