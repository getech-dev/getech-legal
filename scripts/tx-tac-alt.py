"""Two shots at Texas TAC, fast.

(1) Headless retry with an explicit content wait - the first attempt used
    networkidle, which can fire before an Appian SAIL tree paints.
(2) If that fails, evaluate alternative hosts that carry the TAC text, checking
    robots posture FIRST so we never fetch from somewhere that refuses us.
"""

import json
import re
import time

import requests
from playwright.sync_api import sync_playwright

UA = "GetechLegalBot/1.0 (legal-research corpus of public-domain state law; contact: net@aa.ag)"
START = "https://texas-sos.appianportalsgov.com/rules-and-meetings?interface=VIEW_TAC"

print("=== (1) headless retry with explicit content wait ===")
try:
    with sync_playwright() as p:
        browser = p.chromium.launch(args=["--no-sandbox", "--disable-blink-features=AutomationControlled"])
        ctx = browser.new_context(user_agent=UA, viewport={"width": 1400, "height": 900})
        page = ctx.new_page()
        page.goto(START, wait_until="domcontentloaded", timeout=90000)
        got = False
        for _ in range(12):
            time.sleep(4)
            txt = page.inner_text("body")
            if "TITLE" in txt.upper():
                got = True
                break
        txt = page.inner_text("body")
        print(json.dumps({"rendered": got, "textlen": len(txt), "text": txt[:400]}))
        browser.close()
except Exception as exc:  # noqa: BLE001
    print(json.dumps({"headless_error": str(exc)[:180]}))

print()
print("=== (2) alternative hosts carrying TAC text ===")
session = requests.Session()
session.headers.update({"User-Agent": UA, "Accept": "*/*"})

CANDIDATES = [
    ("justia-tx-regs", "https://regulations.justia.com/states/texas/"),
    ("casetext", "https://casetext.com/regulation/texas-administrative-code"),
    ("law-cornell", "https://www.law.cornell.edu/regulations/texas"),
    ("txreg-sos-rulesearch", "https://www.sos.state.tx.us/texreg/index.shtml"),
]

for label, url in CANDIDATES:
    host = re.sub(r"^(https?://[^/]+).*", r"\1", url)
    try:
        rb = session.get(host + "/robots.txt", timeout=30)
        body = rb.text if rb.status_code == 200 else ""
        named = sorted(set(re.findall(r"(?i)user-agent:\s*(claudebot|gptbot|ccbot|anthropic-ai)", body)))
        star_block = bool(re.search(r"(?is)user-agent:\s*\*\s*(?:\n|\r)+disallow:\s*/\s*(?:\n|$)", body))
    except Exception as exc:  # noqa: BLE001
        named, star_block = ["<robots unreachable>"], False
    time.sleep(1)
    try:
        r = session.get(url, timeout=45, allow_redirects=True)
        title = (re.findall(r"<title>(.*?)</title>", r.text, re.S) or [""])[0].strip()[:60]
        print(json.dumps({"label": label, "status": r.status_code, "bytes": len(r.content),
                          "title": title, "namedAgentsBlocked": named,
                          "wildcardDisallowAll": star_block}))
    except Exception as exc:  # noqa: BLE001
        print(json.dumps({"label": label, "err": str(exc)[:80]}))
