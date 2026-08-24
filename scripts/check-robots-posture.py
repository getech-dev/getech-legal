"""Report robots.txt posture per host, distinguishing a NAMED-AGENT REFUSAL
(a human wrote a specific crawler's name and denied it) from a blanket
"User-agent: * Disallow: /" and from an ordinary policy.

Named-agent refusal is treated as a hard line: satisfying it by presenting a
different identity is circumvention, not a robots-is-advisory question.

Usage:  check-robots-posture.py <host-url> [...]
"""

import json
import re
import sys

from curl_cffi import requests

session = requests.Session(impersonate="chrome")

AI_AGENTS = ["claudebot", "claude-web", "anthropic-ai", "gptbot", "chatgpt-user",
             "perplexitybot", "google-extended", "ccbot", "bytespider",
             "meta-external-agent", "applebot-extended", "amazonbot", "cohere-ai"]
TOOL_AGENTS = ["curl", "wget", "scrapy", "python-requests", "httpx", "libwww-perl"]

HOSTS = sys.argv[1:] or [
    "https://delcode.delaware.gov",
    "https://regulations.delaware.gov",
    "https://archive.regulations.delaware.gov",
    "https://courts.delaware.gov",
    "https://www.legis.delaware.gov",
    "https://governor.delaware.gov",
    "https://attorneygeneral.delaware.gov",
]


def parse(body):
    """Return {agent: {'disallow_all': bool, 'crawl_delay': str|None}}."""
    groups, current = {}, []
    for raw in body.splitlines():
        line = raw.split("#")[0].strip()
        if not line:
            continue
        m = re.match(r"(?i)user-agent\s*:\s*(.+)", line)
        if m:
            # consecutive user-agent lines share one rule block
            if current and getattr(parse, "_had_rule", False):
                current = []
            current.append(m.group(1).strip().lower())
            groups.setdefault(current[-1], {"disallow_all": False, "crawl_delay": None})
            parse._had_rule = False
            continue
        m = re.match(r"(?i)disallow\s*:\s*(.*)", line)
        if m and current:
            parse._had_rule = True
            if m.group(1).strip() == "/":
                for a in current:
                    groups[a]["disallow_all"] = True
            continue
        m = re.match(r"(?i)crawl-delay\s*:\s*(\S+)", line)
        if m and current:
            parse._had_rule = True
            for a in current:
                groups[a]["crawl_delay"] = m.group(1)
    return groups


for host in HOSTS:
    try:
        r = session.get(host.rstrip("/") + "/robots.txt", timeout=45)
    except Exception as exc:  # noqa: BLE001
        print(json.dumps({"host": host, "err": str(exc)[:70]}))
        continue

    body = r.text if r.status_code == 200 else ""
    looks_html = body.lstrip().lower().startswith(("<!doctype", "<html"))
    if r.status_code != 200 or looks_html or not body.strip():
        print(json.dumps({"host": host, "status": r.status_code,
                          "posture": "NO ROBOTS POLICY" if not looks_html else "SHELL/HTML (no robots served)",
                          "bytes": len(r.content)}))
        continue

    groups = parse(body)
    named_ai = sorted(a for a in groups if a in AI_AGENTS and groups[a]["disallow_all"])
    named_tools = sorted(a for a in groups if a in TOOL_AGENTS and groups[a]["disallow_all"])
    blanket = groups.get("*", {}).get("disallow_all", False)
    star_delay = groups.get("*", {}).get("crawl_delay")

    if named_ai:
        posture = "NAMED-AGENT REFUSAL (hard line)"
    elif blanket:
        posture = "BLANKET DISALLOW (advisory)"
    else:
        posture = "OK"

    print(json.dumps({"host": host, "status": r.status_code, "bytes": len(r.content),
                      "posture": posture, "named_ai_refused": named_ai,
                      "named_tools_refused": named_tools,
                      "blanket_disallow_all": blanket, "star_crawl_delay": star_delay,
                      "agents_listed": len(groups)}))
