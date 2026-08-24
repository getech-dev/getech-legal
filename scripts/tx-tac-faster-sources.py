"""Fast comparison of TAC sources by CRAWL COST, not just availability.

Known so far:
  SOS Appian portal - text not served to any client (verified headless)
  Cornell LII       - real text, but Crawl-delay: 10 and tens of thousands of sections
  Justia            - Cloudflare challenge (hard line)
  Casetext          - 410 Gone

The deciding metric is crawl-delay x page count, so this checks robots posture
AND whether a source aggregates rules per page (few big pages beats many small
ones) or offers bulk.
"""

import json
import re
import time

import requests

UA = "GetechLegalBot/1.0 (legal-research corpus of public-domain state law; contact: net@aa.ag)"
session = requests.Session()
session.headers.update({"User-Agent": UA, "Accept": "*/*"})

CHALLENGE = ("just a moment", "attention required", "checking your browser", "cf-chl", "captcha")

CANDIDATES = [
    ("public-law-tx", "https://texas.public.law/"),
    ("public-law-tac", "https://texas.public.law/regulations"),
    ("resource-org", "https://law.resource.org/"),
    ("openstates", "https://openstates.org/tx/"),
    ("sos-texreg-rules", "https://www.sos.state.tx.us/texreg/index.shtml"),
]


def robots_for(host):
    try:
        r = session.get(host + "/robots.txt", timeout=25)
        if r.status_code != 200:
            return {"robots": f"status {r.status_code}"}
        body = r.text
        delay = re.findall(r"(?i)crawl-delay:\s*(\d+)", body)
        named = sorted(set(re.findall(r"(?i)user-agent:\s*(claudebot|gptbot|ccbot|anthropic-ai|chatgpt-user)", body)))
        star = re.split(r"(?i)user-agent:\s*\*", body)
        star_disallow_all = False
        if len(star) > 1:
            for line in star[1].splitlines():
                if re.match(r"(?i)\s*user-agent:", line):
                    break
                if re.match(r"(?i)\s*disallow:\s*/\s*$", line):
                    star_disallow_all = True
        return {"crawl_delay": delay[:3], "named_blocked": named, "wildcard_disallow_all": star_disallow_all}
    except Exception as exc:  # noqa: BLE001
        return {"robots_err": str(exc)[:50]}


for label, url in CANDIDATES:
    host = re.sub(r"^(https?://[^/]+).*", r"\1", url)
    rb = robots_for(host)
    time.sleep(1.5)
    try:
        r = session.get(url, timeout=45, allow_redirects=True)
        low = r.text.lower()
        challenged = any(t in low for t in CHALLENGE)
        title = (re.findall(r"<title>(.*?)</title>", r.text, re.S) or [""])[0].strip()[:60]
        tac_hits = len(re.findall(r"(?i)administrative code", r.text))
        print(json.dumps({"label": label, "status": r.status_code, "bytes": len(r.content),
                          "title": title, "bot_challenge": challenged,
                          "admin_code_mentions": tac_hits, **rb}))
    except Exception as exc:  # noqa: BLE001
        print(json.dumps({"label": label, "err": str(exc)[:70], **rb}))
