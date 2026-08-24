"""Build Delaware session-law and Register provenance manifests.

Discovery runs on the VPS because www.legis.delaware.gov returns 403 to the
worker's plain fetch on the SessionLaws index. The artifacts themselves
(chapter PDFs, Register issue PDFs) ARE reachable from the worker, so the
manifests carry official URLs and the worker downloads them directly.

Register discovery uses the official API index, not the archive HTML.  The
replacement site is an Angular SPA: every /register/* URL returns the same
65,540-byte shell, so scraping it for links finds nothing while an archive-only
count still clears any naive threshold.  /api/register/monthlyRegister is the
authoritative index and is complete from Volume 1 Issue 1 (July 1997).

Usage:  build-delaware-provenance-manifests.py <outdir> [register|session-laws|all]
"""

import concurrent.futures
import datetime
import json
import re
import sys
import threading
import time
from pathlib import Path
from urllib.parse import urljoin, urlparse, parse_qs

from curl_cffi import requests

OUT = Path(sys.argv[1] if len(sys.argv) > 1 else "/tmp/de-provenance")
PHASE = sys.argv[2] if len(sys.argv) > 2 else "all"
OUT.mkdir(parents=True, exist_ok=True)

SESSION_ROOT = "https://www.legis.delaware.gov/SessionLaws"
REGISTER_INDEX = "https://regulations.delaware.gov/api/register/monthlyRegister"
REGISTER_FILE = "https://regulations.delaware.gov/api/register/{path}/{pdf}"

session = requests.Session(impersonate="chrome")
_lock = threading.Lock()


def log(**kw):
    print(json.dumps(kw), flush=True)


# www.legis.delaware.gov answers bursts with 403 and needs tens of seconds to
# cool down, so requests are spaced globally across threads and a throttle
# response backs off in seconds rather than milliseconds.
MIN_INTERVAL = float(sys.argv[3]) if len(sys.argv) > 3 else 0.35
WORKERS = int(sys.argv[4]) if len(sys.argv) > 4 else 2
_last_request = [0.0]
_pace = threading.Lock()


def _pace_requests():
    with _pace:
        wait = _last_request[0] + MIN_INTERVAL - time.monotonic()
        if wait > 0:
            time.sleep(wait)
        _last_request[0] = time.monotonic()


def fetch(url, tries=10):
    last = None
    for attempt in range(tries):
        _pace_requests()
        throttled = False
        try:
            response = session.get(url, timeout=90)
            if response.status_code == 200:
                return response
            throttled = response.status_code in (403, 429)
            last = RuntimeError(f"{response.status_code} {url}")
        except Exception as exc:  # noqa: BLE001 - network layer raises many types
            last = exc
        delay = (30 + attempt * 15) if throttled else min(30, 2 * (attempt + 1))
        if throttled:
            log(throttled=url, delay=delay, attempt=attempt + 1)
        time.sleep(delay)
    raise last


def links(html, base):
    return [urljoin(base, value.replace("&amp;", "&")) for value in re.findall(r'href=["\']([^"\']+)', html, re.I)]


# --------------------------------------------------------------------------
# Register of Regulations
# --------------------------------------------------------------------------
def build_register():
    index = fetch(REGISTER_INDEX).json()
    volumes = sorted(index, key=lambda v: v["volumeNumber"])
    volume_numbers = [v["volumeNumber"] for v in volumes]
    expected_volumes = list(range(volume_numbers[0], volume_numbers[-1] + 1))
    if volume_numbers != expected_volumes:
        raise RuntimeError(f"Register volume sequence is not contiguous: missing {sorted(set(expected_volumes) - set(volume_numbers))}")

    items, publish_dates, anomalies = [], [], []
    for volume in volumes:
        issues = sorted(volume["issues"], key=lambda i: i["issue"])
        numbers = [i["issue"] for i in issues]
        if numbers != list(range(1, len(numbers) + 1)):
            anomalies.append({"volume": volume["volumeNumber"], "issueNumbers": numbers})
        for issue in issues:
            if not issue.get("pdfFileId"):
                anomalies.append({"volume": volume["volumeNumber"], "issue": issue["issue"], "reason": "no pdfFileId"})
                continue
            publish_dates.append(issue["publishDate"][:10])
            items.append({
                "url": REGISTER_FILE.format(path=issue["relativeUrlPath"], pdf=issue["pdfFileId"]),
                "stable": f"volume/{issue['volume']}/issue/{issue['issue']}",
                "extension": "pdf",
                "metadata": {
                    "registerId": issue["registerId"],
                    "registerName": issue["registerName"],
                    "relativeUrlPath": issue["relativeUrlPath"],
                    "publishDate": issue["publishDate"][:10],
                    "closingDate": (issue.get("closingDate") or "")[:10],
                },
            })

    first, last = min(publish_dates), max(publish_dates)
    fy, fm = int(first[:4]), int(first[5:7])
    ly, lm = int(last[:4]), int(last[5:7])
    months = (ly - fy) * 12 + (lm - fm) + 1

    # The archive site exposes 336 issue PDFs (July 1997 - June 2025).  Anything
    # at or below that means the post-June-2025 issues were silently dropped.
    if last <= "2025-06-30":
        raise RuntimeError(f"Register index has no post-June-2025 issue; newest is {last}")
    if len(items) < 336:
        raise RuntimeError(f"Register inventory below the archive-verified floor: {len(items)} < 336")
    if len(items) != months:
        anomalies.append({"reason": "issue count does not match monthly cadence", "issues": len(items), "monthsSpanned": months})

    (OUT / "register.json").write_text(json.dumps(items), encoding="utf-8")
    (OUT / "register-derivation.json").write_text(json.dumps({
        "source": REGISTER_INDEX,
        "publisher": "Delaware Office of the Registrar of Regulations",
        "volumes": len(volumes),
        "volumeRange": [volume_numbers[0], volume_numbers[-1]],
        "issues": len(items),
        "firstPublishDate": first,
        "lastPublishDate": last,
        "monthsSpanned": months,
        "archiveFloor": 336,
        "anomalies": anomalies,
    }, indent=1), encoding="utf-8")
    log(phase="register", issues=len(items), volumes=len(volumes), first=first, last=last, monthsSpanned=months, anomalies=len(anomalies))


# --------------------------------------------------------------------------
# Session laws (Laws of Delaware)
# --------------------------------------------------------------------------
def build_session_laws():
    html = fetch(SESSION_ROOT).text
    pairs = re.findall(r'<a[^>]+href=["\']([^"\']*SessionLaws/Chapters\?volume=(\d+))[^>]*>(.*?)</a>', html, re.I | re.S)
    volumes = {}
    for href, site_id, label in pairs:
        text = re.sub(r"<[^>]+>", "", label).strip()
        match = re.match(r"(\d+)\s*-", text)
        if not match:
            raise RuntimeError(f"Unparsable session-law volume label: {text!r}")
        volumes[int(site_id)] = {"lawsVolume": int(match.group(1)), "label": text, "url": urljoin(SESSION_ROOT, href)}

    laws_volumes = sorted(v["lawsVolume"] for v in volumes.values())
    if len(laws_volumes) != len(set(laws_volumes)):
        raise RuntimeError("Duplicate Laws of Delaware volume numbers in the index")
    gaps = [n for n in range(laws_volumes[0], laws_volumes[-1] + 1) if n not in laws_volumes]
    if gaps:
        raise RuntimeError(f"Laws of Delaware volume sequence has gaps: {gaps}")
    log(phase="session-laws", volumes=len(volumes), lawsVolumeRange=[laws_volumes[0], laws_volumes[-1]])

    # Stage 1: chapter URLs per volume (cheap, checkpointed).
    chapters_path = OUT / "session-law-chapters.json"
    if chapters_path.exists():
        chapters = json.loads(chapters_path.read_text(encoding="utf-8"))
    else:
        chapters = {}
    todo = [(sid, meta) for sid, meta in volumes.items() if str(sid) not in chapters]

    def volume_chapters(entry):
        site_id, meta = entry
        page = fetch(meta["url"]).text
        found = sorted(set(u for u in links(page, meta["url"]) if "/SessionLaws/Chapter?id=" in u))
        return str(site_id), found

    if todo:
        with concurrent.futures.ThreadPoolExecutor(max_workers=WORKERS) as executor:
            for site_id, found in executor.map(volume_chapters, todo):
                chapters[site_id] = found
                if len(chapters) % 10 == 0:
                    chapters_path.write_text(json.dumps(chapters), encoding="utf-8")
                    log(phase="session-laws", volumesResolved=len(chapters), total=len(volumes))
        chapters_path.write_text(json.dumps(chapters), encoding="utf-8")

    if len(chapters) != len(volumes):
        raise RuntimeError(f"Chapter discovery incomplete: {len(chapters)} of {len(volumes)} volumes")
    empty = [sid for sid, urls in chapters.items() if not urls]
    if empty:
        raise RuntimeError(f"Volumes returned zero chapters: {empty}")

    flat = []
    for site_id, urls in chapters.items():
        laws_volume = volumes[int(site_id)]["lawsVolume"]
        for url in urls:
            flat.append((laws_volume, url))
    flat.sort(key=lambda row: (row[0], row[1]))
    log(phase="session-laws", chaptersDiscovered=len(flat), volumes=len(chapters))

    # Stage 2: resolve each chapter's authenticated PDF (checkpointed).
    resolved_path = OUT / "session-law-resolved.json"
    resolved = json.loads(resolved_path.read_text(encoding="utf-8")) if resolved_path.exists() else {}
    pending = [row for row in flat if row[1] not in resolved]
    log(phase="session-laws", toResolve=len(pending), alreadyResolved=len(resolved))

    counter = {"n": 0}
    html_dir = OUT / "chapter-html"
    html_dir.mkdir(exist_ok=True)

    def resolve(row):
        _, chapter_url = row
        page = fetch(chapter_url).text
        candidates = sorted(set(u for u in links(page, chapter_url) if "/SessionLaws/Chapter/GetPdfDocument?" in u))
        # Pre-1900s volumes were never issued as authenticated PDFs - the chapter
        # page itself carries the full enacted text.  Discovery already holds
        # those bytes, so persist them here instead of making the ingester fetch
        # the identical page a second time (~24k redundant requests).
        if not candidates:
            chapter_id = parse_qs(urlparse(chapter_url).query)["id"][0]
            (html_dir / f"{chapter_id}.html").write_text(page, encoding="utf-8")
        with _lock:
            counter["n"] += 1
            if counter["n"] % 250 == 0:
                log(phase="session-laws", resolved=counter["n"], pending=len(pending))
        return chapter_url, candidates

    if pending:
        with concurrent.futures.ThreadPoolExecutor(max_workers=WORKERS) as executor:
            for index, (chapter_url, candidates) in enumerate(executor.map(resolve, pending), 1):
                resolved[chapter_url] = candidates
                if index % 500 == 0:
                    with _lock:
                        resolved_path.write_text(json.dumps(resolved), encoding="utf-8")
        resolved_path.write_text(json.dumps(resolved), encoding="utf-8")

    # Build the manifest.  A chapter without a PDF is NOT absent - its official
    # chapter page is captured instead, the same rule applied to PDF-less
    # regulation routes.
    html_dir = OUT / "chapter-html"
    items, anomalies = [], []
    for laws_volume, chapter_url in flat:
        chapter_id = parse_qs(urlparse(chapter_url).query)["id"][0]
        stable = f"volume/{laws_volume}/chapter/{chapter_id}"
        candidates = resolved.get(chapter_url) or []
        if len(candidates) == 1:
            items.append({"url": candidates[0], "stable": stable, "extension": "pdf",
                          "metadata": {"lawsVolume": laws_volume, "chapterPage": chapter_url}})
        elif not candidates:
            anomalies.append({"chapter": chapter_url, "reason": "no authenticated PDF", "captured": "chapter HTML"})
            entry = {"url": chapter_url, "stable": stable, "extension": "html",
                     "metadata": {"lawsVolume": laws_volume, "representation": "official chapter page"}}
            # Prefer the copy discovery already saved; only fall back to a
            # re-fetch for chapters resolved before HTML capture was added.
            local = html_dir / f"{chapter_id}.html"
            if local.exists():
                entry["file"] = str(local)
                entry["contentType"] = "text/html"
            items.append(entry)
        else:
            anomalies.append({"chapter": chapter_url, "reason": f"{len(candidates)} PDFs", "captured": "all"})
            for position, candidate in enumerate(candidates, 1):
                items.append({"url": candidate, "stable": f"{stable}/doc/{position}", "extension": "pdf",
                              "metadata": {"lawsVolume": laws_volume, "chapterPage": chapter_url}})

    stables = [i["stable"] for i in items]
    if len(stables) != len(set(stables)):
        raise RuntimeError("Duplicate stable ids in the session-law manifest")

    (OUT / "session-laws.json").write_text(json.dumps(items), encoding="utf-8")
    (OUT / "session-laws-derivation.json").write_text(json.dumps({
        "source": SESSION_ROOT,
        "publisher": "Delaware General Assembly",
        "volumes": len(volumes),
        "lawsVolumeRange": [laws_volumes[0], laws_volumes[-1]],
        "chaptersDiscovered": len(flat),
        "artifacts": len(items),
        "pdfArtifacts": sum(1 for i in items if i["extension"] == "pdf"),
        "htmlFallbacks": sum(1 for i in items if i["extension"] == "html"),
        "anomalies": anomalies,
    }, indent=1), encoding="utf-8")
    log(phase="session-laws", completed=True, chapters=len(flat), artifacts=len(items),
        htmlFallbacks=sum(1 for i in items if i["extension"] == "html"), anomalies=len(anomalies))


if PHASE in ("register", "all"):
    build_register()
if PHASE in ("session-laws", "all"):
    build_session_laws()
log(completed=True, phase=PHASE, out=str(OUT))
