import json
import sys
import time
from pathlib import Path

from curl_cffi import requests

API = "https://regulations.delaware.gov/api/AdminCode/"
OUT = Path(sys.argv[1] if len(sys.argv) > 1 else "/tmp/de-regulation-manifest.json")
session = requests.Session(impersonate="chrome")


def call(path, body=None):
    for attempt in range(12):
        try:
            response = session.get(API + path, timeout=90) if body is None else session.post(API + path, json=body, timeout=90)
            if response.status_code == 200:
                return response.json()
            delay = 20 if response.status_code == 403 else min(30, attempt + 1)
            print(json.dumps({"retry": path, "status": response.status_code, "delay": delay}), flush=True)
        except Exception as exc:
            delay = min(30, attempt + 1)
            print(json.dumps({"retry": path, "error": str(exc), "delay": delay}), flush=True)
        time.sleep(delay)
    raise RuntimeError(f"API request failed after retries: {path}")


def walk(nodes, routes):
    for node in nodes or []:
        route = node.get("publicSiteRegulationUniqueUrl")
        if route and node.get("hasHtml") and not node.get("isRepealed"):
            routes.append(route)
        walk(node.get("units"), routes)


titles = call("titles")
routes = []
for index, title in enumerate(titles, 1):
    detail = call("title", {"regulationUrl": title["publicSiteRegulationUniqueUrl"]})
    walk(detail.get("regulatoryUnits"), routes)
    print(json.dumps({"titles": index, "totalTitles": len(titles), "routes": len(routes)}), flush=True)

routes = list(dict.fromkeys(routes))
items = []
missing = []
for index, route in enumerate(routes, 1):
    detail = call("regulation", {"regulationUrl": route})
    pdf_id = detail.get("pdfId")
    parts = [part for part in route.split("/") if part]
    if pdf_id:
        items.append({
            "url": f"{API}{parts[1]}/{parts[-1]}/{pdf_id}",
            "stable": f"{parts[1]}/regulation/{parts[-1]}",
        })
    else:
        missing.append(route)
    if index % 25 == 0 or index == len(routes):
        OUT.write_text(json.dumps(items), encoding="utf-8")
        print(json.dumps({"completed": index, "total": len(routes), "pdfs": len(items), "missing": len(missing)}), flush=True)
    time.sleep(0.2)

if len(items) < 1000:
    raise RuntimeError(f"Incomplete PDF inventory: {len(items)} of {len(routes)} active routes; missing {len(missing)}")
print(json.dumps({"completed": True, "activeRoutes": len(routes), "pdfs": len(items), "missingRoutes": missing}), flush=True)
