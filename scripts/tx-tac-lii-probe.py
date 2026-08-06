"""Evaluate Cornell LII as the TAC text source.

The official SOS portal is addressable only to subchapter level; rule text needs
stateful interactions that render nothing capturable.  LII (Legal Information
Institute, Cornell Law School) republishes the TAC.  The rule text itself is a
public-domain government edict; LII's contribution is arrangement.

Checks robots posture FIRST, then structure and scale.
"""

import json
import re
import time
from urllib.parse import urljoin

import requests

UA = "GetechLegalBot/1.0 (legal-research corpus of public-domain state law; contact: net@aa.ag)"
session = requests.Session()
session.headers.update({"User-Agent": UA, "Accept": "*/*"})

print("=== robots.txt (verbatim, first 1500 chars) ===")
r = session.get("https://www.law.cornell.edu/robots.txt", timeout=45)
print(f"status={r.status_code} bytes={len(r.content)}")
print(r.text[:1500])

body = r.text if r.status_code == 200 else ""
named = sorted(set(re.findall(r"(?i)user-agent:\s*([a-z0-9_\-]*(?:bot|gpt|claude|ai)[a-z0-9_\-]*)", body)))
print(json.dumps({"named_agents_in_file": named[:20]}))

# Is /regulations/texas disallowed for *?
star = re.split(r"(?i)user-agent:\s*\*", body)
star_rules = []
if len(star) > 1:
    for line in star[1].splitlines():
        if re.match(r"(?i)\s*user-agent:", line):
            break
        if line.strip():
            star_rules.append(line.strip())
print(json.dumps({"wildcard_rules": star_rules[:25]}))

print()
print("=== structure ===")
time.sleep(1)
root = "https://www.law.cornell.edu/regulations/texas"
r = session.get(root, timeout=60)
links = sorted(set(urljoin(root, x) for x in re.findall(r'href=["\']([^"\']+)', r.text, re.I)))
tac = [x for x in links if "/regulations/texas" in x]
print(json.dumps({"status": r.status_code, "bytes": len(r.content),
                  "tac_links": len(tac), "sample": [x.replace("https://www.law.cornell.edu", "") for x in tac[:15]]}))

txt = re.sub(r"<[^>]+>", " ", re.sub(r"(?is)<script.*?</script>", "", r.text))
txt = re.sub(r"\s+", " ", txt).strip()
print(json.dumps({"page_text": txt[:500]}))
