"""Print the COMPLETE robots.txt for the Texas hosts and resolve the one
question that decides everything: is there a `User-agent: *` group, and what
does it permit?

A named-agent block plus a permissive wildcard is a different situation from a
named-agent block with no wildcard.  Earlier reads showed only a keyword-filtered
slice, which is a proxy - this reads the artifact.
"""

import re

from curl_cffi import requests

session = requests.Session(impersonate="chrome")

for host in ["https://www.texasattorneygeneral.gov", "https://gov.texas.gov"]:
    r = session.get(host + "/robots.txt", timeout=45)
    body = r.text
    print("=" * 70)
    print(f"{host}/robots.txt   status={r.status_code} bytes={len(r.content)}")
    print("=" * 70)
    print(body)
    print()

    # Resolve the wildcard group explicitly.
    groups, current, rules = [], [], []
    for raw in body.splitlines():
        line = raw.split("#")[0].strip()
        if not line:
            continue
        m = re.match(r"(?i)user-agent\s*:\s*(.+)", line)
        if m:
            if rules:
                groups.append((current, rules))
                current, rules = [], []
            current.append(m.group(1).strip())
        elif current:
            rules.append(line)
    if current:
        groups.append((current, rules))

    print(f"--- parsed groups for {host} ---")
    for agents, rs in groups:
        if any(a == "*" for a in agents):
            print(f"  WILDCARD GROUP  agents={agents}")
            for rule in rs:
                print(f"      {rule}")
    if not any("*" in a for a, _ in groups):
        print("  NO `User-agent: *` GROUP PRESENT")
    print()
