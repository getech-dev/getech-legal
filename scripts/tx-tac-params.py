"""Map the TAC portal's deep-link parameters.

Clicking a title yields ?interface=VIEW_TAC&title=1, so the portal is
URL-addressable rather than purely stateful.  Find the parameter names for the
deeper levels (part / chapter / rule) so the corpus can be enumerated by
constructing URLs instead of driving thousands of clicks.
"""

import json
import re
import time

from playwright.sync_api import sync_playwright

UA = "GetechLegalBot/1.0 (legal-research corpus of public-domain state law; contact: net@aa.ag)"
BASE = "https://texas-sos.appianportalsgov.com/rules-and-meetings?interface=VIEW_TAC"

SKIP = ("SKIP TO", "HOME", "RULES &", "VIEW TAC")


def is_breadcrumb(t):
    # "TITLE 1", "PART 3", "CHAPTER 5" alone are breadcrumbs back up the tree.
    return bool(re.fullmatch(r"(TITLE|PART|CHAPTER|SUBCHAPTER)\s+[\w.-]+", t.strip(), re.I))


with sync_playwright() as p:
    browser = p.chromium.launch(args=["--no-sandbox"])
    page = browser.new_context(user_agent=UA, viewport={"width": 1400, "height": 900}).new_page()

    def settle(tries=10):
        prev = ""
        for _ in range(tries):
            time.sleep(3)
            txt = page.inner_text("body")
            if txt and txt == prev:
                return txt
            prev = txt
        return prev

    page.goto(BASE + "&title=1", wait_until="domcontentloaded", timeout=90000)
    settle()
    print(json.dumps({"level": "title=1", "url": page.url, "text": page.inner_text("body")[:300]}))

    # Walk down four levels, always choosing a real child (not a breadcrumb).
    for level in range(4):
        links = page.get_by_role("link")
        n = links.count()
        cands = []
        for i in range(min(n, 90)):
            try:
                t = links.nth(i).inner_text().strip().replace("\n", " ")
            except Exception:  # noqa: BLE001
                continue
            if not t or t.upper().startswith(SKIP) or is_breadcrumb(t):
                continue
            cands.append((i, t))
        if not cands:
            print(json.dumps({"level": level, "note": "no child links", "total": n}))
            break
        idx, label = cands[0]
        before = page.url
        try:
            links.nth(idx).click(timeout=20000)
        except Exception as exc:  # noqa: BLE001
            print(json.dumps({"level": level, "err": str(exc)[:80]}))
            break
        settle()
        txt = page.inner_text("body")
        print(json.dumps({"level": level, "clicked": label[:60], "urlBefore": before[-70:],
                          "urlAfter": page.url[-90:], "childCount": len(cands),
                          "head": txt[:260]}))
        if page.url == before:
            print(json.dumps({"level": level, "note": "URL did not change - level is stateful, not addressable"}))
            break

    browser.close()
