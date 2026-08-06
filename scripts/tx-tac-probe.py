"""Probe for a still-working route to the Texas Administrative Code.

The SOS TAC viewer 'moved' to an Appian portal whose SAIL protocol is
POST-based and session-bound.  Before committing to that, test whether the
legacy Oracle-backed readtac endpoints still serve content, and whether any
static/bulk export exists.
"""

import json
import re
import time

import requests

CONTACT = "net@aa.ag"
UA = f"GetechLegalBot/1.0 (legal-research corpus of public-domain state law; contact: {CONTACT})"
session = requests.Session()
session.headers.update({"User-Agent": UA, "Accept": "*/*"})

CANDIDATES = [
    # legacy Oracle viewer entry points
    ("tacpage-t1", "https://texreg.sos.state.tx.us/public/readtac$ext.TacPage?sl=R&app=9&p_dir=&p_rloc=&p_tloc=&p_ploc=&pg=1&p_tac=&ti=1&pt=1&ch=1&rl=1"),
    ("viewtac", "https://texreg.sos.state.tx.us/public/readtac$ext.ViewTAC?tac_view=2&ti=1"),
    ("tacpage-plain", "https://texreg.sos.state.tx.us/public/readtac$ext.TacPage"),
    # possible alternate hosts
    ("sos-tac-root", "https://www.sos.state.tx.us/tac/"),
    ("sos-tachelp", "https://www.sos.state.tx.us/texreg/tachelp.shtml"),
    # appian portal ui endpoint (GET)
    ("appian-ui", "https://texas-sos.appianportalsgov.com/rules-and-meetings/_/ui?interface=VIEW_TAC"),
]

for label, url in CANDIDATES:
    time.sleep(1.2)
    try:
        r = session.get(url, timeout=60, allow_redirects=True)
    except Exception as exc:  # noqa: BLE001
        print(json.dumps({"label": label, "err": str(exc)[:70]}))
        continue
    ctype = (r.headers.get("content-type") or "").split(";")[0]
    body = r.text if "text" in ctype or "json" in ctype else ""
    title = (re.findall(r"<title>(.*?)</title>", body, re.S) or [""])[0].strip()[:60]
    txt = re.sub(r"<[^>]+>", " ", re.sub(r"(?is)<script.*?</script>", "", body))
    txt = re.sub(r"\s+", " ", txt).strip()
    print(json.dumps({"label": label, "status": r.status_code, "bytes": len(r.content),
                      "ct": ctype, "title": title, "final": r.url[:90],
                      "text": txt[:220]}))
