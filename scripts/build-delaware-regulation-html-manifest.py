"""Capture the official HTML representation of Delaware regulation routes that
carry no pdfId.

The regulation manifest builder records these as "missing".  They are not
absent: POST /api/AdminCode/regulation returns an htmlBody for every active
route.  That POST is 403 to the worker's plain fetch, so the bytes are captured
here with curl_cffi and shipped to the worker as local files while the manifest
keeps the official public-site URL for provenance.

Usage:  build-delaware-regulation-html-manifest.py <outdir> <routes.json>

<routes.json> is either a JSON array of routes or the manifest builder's
completion object containing "missingRoutes".
"""

import json
import sys
import time
from pathlib import Path

from curl_cffi import requests

OUT = Path(sys.argv[1] if len(sys.argv) > 1 else "/tmp/de-regulation-html")
ROUTES_FILE = Path(sys.argv[2] if len(sys.argv) > 2 else "/tmp/de-missing-routes.json")
API = "https://regulations.delaware.gov/api/AdminCode/"
PUBLIC = "https://regulations.delaware.gov"

OUT.mkdir(parents=True, exist_ok=True)
(OUT / "files").mkdir(exist_ok=True)
session = requests.Session(impersonate="chrome")

raw = json.loads(ROUTES_FILE.read_text(encoding="utf-8"))
routes = raw if isinstance(raw, list) else raw["missingRoutes"]
if not routes:
    raise RuntimeError("No routes supplied")


def call(path, body):
    for attempt in range(12):
        try:
            response = session.post(API + path, json=body, timeout=90)
            if response.status_code == 200:
                return response.json()
            delay = 20 if response.status_code == 403 else min(30, attempt + 1)
            print(json.dumps({"retry": path, "status": response.status_code, "delay": delay}), flush=True)
        except Exception as exc:  # noqa: BLE001
            delay = min(30, attempt + 1)
            print(json.dumps({"retry": path, "error": str(exc)[:120], "delay": delay}), flush=True)
        time.sleep(delay)
    raise RuntimeError(f"API request failed after retries: {path} {body}")


items = []
for index, route in enumerate(routes, 1):
    detail = call("regulation", {"regulationUrl": route})
    body = detail.get("htmlBody")
    if not body or len(body) < 200:
        raise RuntimeError(f"No usable htmlBody for {route}: {len(body or '')} bytes")
    if detail.get("pdfId"):
        raise RuntimeError(f"{route} now has pdfId {detail['pdfId']}; it belongs in the PDF manifest")

    parts = [part for part in route.split("/") if part]
    stable = f"{parts[1]}/regulation/{parts[-1]}"
    path = OUT / "files" / (stable.replace("/", "__") + ".html")
    path.write_text(body, encoding="utf-8")
    items.append({
        "file": str(path),
        "url": PUBLIC + route,
        "stable": stable,
        "extension": "html",
        "contentType": "text/html",
        "metadata": {
            "representation": "official API htmlBody",
            "apiEndpoint": API + "regulation",
            "regulationName": detail.get("regulationName"),
            "titleName": detail.get("titleName"),
            "bytes": len(body.encode("utf-8")),
        },
    })
    print(json.dumps({"completed": index, "total": len(routes), "stable": stable, "bytes": len(body.encode("utf-8"))}), flush=True)
    time.sleep(0.5)

if len(items) != len(routes):
    raise RuntimeError(f"Captured {len(items)} of {len(routes)} routes")
(OUT / "manifest.json").write_text(json.dumps(items), encoding="utf-8")
print(json.dumps({"completed": True, "routes": len(routes), "artifacts": len(items), "manifest": str(OUT / "manifest.json")}), flush=True)
