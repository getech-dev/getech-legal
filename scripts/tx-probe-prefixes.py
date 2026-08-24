"""Brute-force the Texas statutes FileServerPath / TCASCore relative prefixes.

The SPA builds downloads as FileServerPath + "/{code}/{fmt}/{chapter}{ext}" and
API calls as TCASCore + "QuickSearch/...".  Both are same-origin relative
prefixes baked into the bundle, and every unknown path falls through to the
250,874-byte SPA shell - so a real hit is anything whose length differs.
"""

import json

from curl_cffi import requests

HOST = "https://statutes.capitol.texas.gov"
SHELL = 250874
session = requests.Session(impersonate="chrome")

prefixes = [
    "", "/statutes", "/Statutes", "/statutesdocs", "/StatutesDocs", "/docs", "/Docs",
    "/files", "/Files", "/fileserver", "/FileServer", "/tcas", "/TCAS", "/tcascore",
    "/content", "/Content", "/statute", "/data", "/documents", "/Documents",
    "/resources", "/Resources", "/statutefiles", "/pub", "/public",
]

# A file that must exist under the real prefix: the Agriculture Code chapter 1 HTML.
probes = ["/AG/htm/AG.1.htm", "/zips/AG.pdf.zip", "/sdocs/AG.1.pdf"]

print("=== FileServerPath candidates ===")
for prefix in prefixes:
    for probe in probes:
        url = HOST + prefix + probe
        try:
            r = session.get(url, timeout=45, headers={"Accept": "*/*"})
            n = len(r.content)
            if r.status_code == 200 and n != SHELL:
                print(json.dumps({"HIT": prefix + probe, "status": r.status_code, "bytes": n,
                                  "ct": (r.headers.get("content-type") or "").split(";")[0],
                                  "magic": r.content[:5].decode("latin-1")}))
            elif r.status_code not in (200, 404):
                print(json.dumps({"odd": prefix + probe, "status": r.status_code, "bytes": n}))
        except Exception as exc:  # noqa: BLE001
            print(json.dumps({"err": prefix + probe, "msg": str(exc)[:60]}))

print("=== TCASCore candidates ===")
api_prefixes = ["/api/", "/tcascore/", "/TCASCore/", "/core/", "/services/", "/statutes/api/", "/tcas/api/"]
for prefix in api_prefixes:
    url = HOST + prefix + "QuickSearch/PopulateChapterList/1/1"
    try:
        r = session.get(url, timeout=45, headers={"Accept": "application/json"})
        n = len(r.content)
        if n != SHELL:
            print(json.dumps({"API": prefix, "status": r.status_code, "bytes": n,
                              "ct": (r.headers.get("content-type") or "").split(";")[0],
                              "peek": r.text[:120]}))
    except Exception as exc:  # noqa: BLE001
        print(json.dumps({"err": prefix, "msg": str(exc)[:60]}))
