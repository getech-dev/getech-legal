"""Build Delaware executive-order and AG-opinion manifests.

Both hosts are robots-clean (no named-agent refusal, no blanket disallow) -
verified with check-robots-posture.py before writing this.

Executive orders: governor.delaware.gov exposes an archive filterable by
?approved-year=YYYY.  The landing page alone shows only the sitting governor,
so the year filter is what reaches prior administrations.

AG opinions: WordPress date-slug posts under /YYYY/MM/DD/<YY>-ib<NN>-...  with
paginated listing at /opinions/page/N/.  Completeness is a contiguous
IB-sequence check per year, not a count threshold.

Usage:  build-delaware-eo-ag-manifests.py <outdir> [eo|ag|all] [interval] [probe]
        probe=1 stops after discovering structure, writing nothing.
"""

import json
import re
import sys
import time
from hashlib import sha1
from pathlib import Path
from urllib.parse import urljoin, urlparse

from curl_cffi import requests

OUT = Path(sys.argv[1] if len(sys.argv) > 1 else "/tmp/de-eo-ag")
PHASE = sys.argv[2] if len(sys.argv) > 2 else "all"
INTERVAL = float(sys.argv[3]) if len(sys.argv) > 3 else 1.0
PROBE = len(sys.argv) > 4 and sys.argv[4] == "1"
OUT.mkdir(parents=True, exist_ok=True)

session = requests.Session(impersonate="chrome")
EO_ROOT = "https://governor.delaware.gov/executive-orders/"
AG_ROOT = "https://attorneygeneral.delaware.gov/opinions/"


def log(**kw):
    print(json.dumps(kw), flush=True)


def fetch(url, tries=8):
    last = None
    for attempt in range(tries):
        time.sleep(INTERVAL)
        try:
            r = session.get(url, timeout=90)
            if r.status_code == 200:
                return r
            if r.status_code == 404:
                return None
            last = RuntimeError(f"{r.status_code} {url}")
            if r.status_code in (403, 429):
                log(throttled=url, delay=30, attempt=attempt + 1)
                time.sleep(30 + attempt * 15)
                continue
        except Exception as exc:  # noqa: BLE001
            last = exc
        time.sleep(min(30, 2 * (attempt + 1)))
    raise last


def links(r, base):
    return [urljoin(base, x) for x in re.findall(r'href=["\']([^"\']+)', r.text, re.I)]


def build_eo():
    """Enumerate /executive-orders/executive-order-<N>/ until the series ends.

    Delaware numbers executive orders per ADMINISTRATION, not per year, so a
    per-year gap check reports false positives (EO 1-14 fell in 2025, 15-25 in
    2026).  Walking the permalink sequence and confirming the first absent
    number 404s is the real completeness proof.

    Known limitation, recorded rather than hidden: governor.delaware.gov serves
    only the sitting governor (WordPress site 219).  Prior administrations'
    orders are NOT reachable here and need a separate official source.
    """
    items, missing_streak, number = [], 0, 0
    while missing_streak < 5 and number < 400:
        number += 1
        r = fetch(f"{EO_ROOT}executive-order-{number}/")
        if r is None:
            missing_streak += 1
            continue
        missing_streak = 0
        pdfs = sorted(set(u for u in links(r, EO_ROOT)
                          if u.lower().split("?")[0].endswith(".pdf")
                          and "/wp-content/uploads/" in u))
        if not pdfs:
            log(phase="eo", number=number, note="permalink live but no PDF attached")
            continue
        path = urlparse(pdfs[0]).path
        site = (re.findall(r"/sites/(\d+)/", path) or ["0"])[0]
        title = (re.findall(r"<title>(.*?)</title>", r.text, re.S) or [""])[0].strip()[:120]
        items.append({"url": pdfs[0], "stable": f"site/{site}/eo/{number}", "extension": "pdf",
                      "metadata": {"eoNumber": number, "wpSite": site, "title": title,
                                   "permalink": f"/executive-orders/executive-order-{number}/",
                                   "fileName": path.rsplit("/", 1)[-1]}})
        if number % 10 == 0:
            log(phase="eo", enumerated=number, artifacts=len(items))

    # Cross-check against the archive listing.  The two methods disagreed on the
    # first run (permalink 23 vs listing 25) because some orders sit at a slug
    # other than /executive-order-<N>/.  Take the union and record the delta
    # rather than trusting whichever number is larger.
    by_pdf = {i["url"]: i for i in items}
    listing_only, listing_seen = [], 0
    listing_pages = [EO_ROOT, EO_ROOT + "page/2/", EO_ROOT + "page/3/"]
    for page in listing_pages:
        r = fetch(page)
        if r is None:
            continue
        for url in links(r, EO_ROOT):
            if not url.lower().split("?")[0].endswith(".pdf") or "/wp-content/uploads/" not in url:
                continue
            listing_seen += 1
            if url in by_pdf:
                continue
            path = urlparse(url).path
            site = (re.findall(r"/sites/(\d+)/", path) or ["0"])[0]
            name = path.rsplit("/", 1)[-1]
            num = (re.findall(r"EO[-_ ]?0*(\d+)", name, re.I) or [None])[0]
            claimed = f"site/{site}/eo/{int(num)}" if num else None
            meta = {"eoNumber": int(num) if num else None, "wpSite": site,
                    "fileName": name, "discoveredVia": "archive listing"}
            # The publisher mis-numbers files: two distinct orders both shipped as
            # EO0016 while /executive-order-17/ 404s.  Never let a filename-derived
            # number overwrite an authoritative permalink-derived one - the
            # ingester's ON CONFLICT DO NOTHING would drop a real document.  Keep
            # both, and record the conflict instead of asserting a number.
            if claimed and any(i["stable"] == claimed for i in by_pdf.values()):
                meta["numberConflict"] = (f"filename claims EO {int(num)} but that number is already "
                                          f"held by the /executive-order-{int(num)}/ permalink; "
                                          f"number not asserted for this document")
                stable = f"site/{site}/doc/{sha1(path.encode()).hexdigest()[:8]}"
                meta["eoNumber"] = None
            else:
                stable = claimed or f"site/{site}/doc/{sha1(path.encode()).hexdigest()[:8]}"
            entry = {"url": url, "stable": stable, "extension": "pdf", "metadata": meta}
            by_pdf[url] = entry
            listing_only.append(entry["stable"])

    items = list(by_pdf.values())
    numbers = sorted(i["metadata"]["eoNumber"] for i in items if i["metadata"].get("eoNumber"))
    gaps = [n for n in range(numbers[0], numbers[-1] + 1) if n not in numbers] if numbers else []
    stables = [i["stable"] for i in items]
    derivation = {
        "source": EO_ROOT, "publisher": "Office of the Governor of Delaware",
        "method": ("sequential permalink enumeration until 5 consecutive 404s, "
                   "unioned with the archive listing pages"),
        "artifacts": len(items),
        "recoveredFromListingOnly": listing_only,
        "numberRange": [numbers[0], numbers[-1]] if numbers else [],
        "sequenceGaps": gaps,
        "duplicateStableIds": sorted(set(s for s in stables if stables.count(s) > 1)),
        "coverageLimitation": ("governor.delaware.gov serves only the sitting governor "
                               "(WordPress site 219). Executive orders of prior Delaware "
                               "governors are NOT covered by this source. They do appear "
                               "within the Register of Regulations Governor's section "
                               "(us-de-register, 350 issues) but not as discrete artifacts."),
    }
    log(phase="eo", artifacts=len(items), numberRange=derivation["numberRange"],
        gaps=len(gaps), dupes=len(derivation["duplicateStableIds"]))
    if not PROBE:
        (OUT / "executive-orders.json").write_text(json.dumps(items), encoding="utf-8")
        (OUT / "executive-orders-derivation.json").write_text(json.dumps(derivation, indent=1), encoding="utf-8")
    return derivation


def build_ag():
    first = fetch(AG_ROOT)
    page_nums = [int(n) for n in re.findall(r"/opinions/page/(\d+)", first.text)]
    last_page = max(page_nums) if page_nums else 1
    log(phase="ag", lastPage=last_page)

    posts = {}
    for page in range(1, last_page + 1):
        url = AG_ROOT if page == 1 else f"{AG_ROOT}page/{page}/"
        r = fetch(url)
        if r is None:
            log(phase="ag", page=page, note="404 - stopping")
            break
        page_posts = sorted(set(x for x in links(r, url)
                                if re.search(r"/\d{4}/\d{2}/\d{2}/", x)
                                and "attorneygeneral.delaware.gov" in x))
        for p in page_posts:
            posts[p] = page
        if page % 10 == 0 or page == last_page:
            log(phase="ag", page=page, of=last_page, posts=len(posts))

    items, unparsed = [], []
    for url in sorted(posts):
        path = urlparse(url).path
        m = re.search(r"/(\d{4})/(\d{2})/(\d{2})/(\d{2})-(ib|op)(\d+)", path, re.I)
        if not m:
            unparsed.append(url)
            slug = re.sub(r"[^A-Za-z0-9]+", "-", path.strip("/")).strip("-")
            items.append({"url": url, "stable": f"post/{slug}", "extension": "html",
                          "metadata": {"representation": "official opinion post"}})
            continue
        year, mo, day, yy, kind, num = m.groups()
        # Series number alone collides, and so does number+date: the same
        # YY-IBNN can appear on two distinct permalinks. Colliding stable ids
        # are silently swallowed by the ingester's ON CONFLICT DO NOTHING, so
        # the permalink - the publisher's own unique key - is folded in via a
        # deterministic short hash to guarantee one artifact per document.
        digest = sha1(path.encode("utf-8")).hexdigest()[:8]
        items.append({"url": url,
                      "stable": f"{kind.lower()}/{yy}/{int(num)}/{year}{mo}{day}/{digest}",
                      "extension": "html",
                      "metadata": {"published": f"{year}-{mo}-{day}", "series": kind.upper(),
                                   "seriesYear": yy, "number": int(num), "permalink": path}})

    seq = {}
    for i in items:
        md = i["metadata"]
        if "number" in md:
            seq.setdefault((md["series"], md["seriesYear"]), []).append(md["number"])
    gaps = {}
    for (kind, yy), nums in seq.items():
        clean = sorted(nums)
        missing = [n for n in range(min(clean), max(clean) + 1) if n not in clean]
        if missing:
            gaps[f"{kind}-{yy}"] = missing

    stables = [i["stable"] for i in items]
    derivation = {"source": AG_ROOT, "publisher": "Delaware Department of Justice",
                  "listingPages": last_page, "artifacts": len(items),
                  "duplicateStableIds": sorted(set(s for s in stables if stables.count(s) > 1)),
                  "unparsedSlugs": unparsed[:20], "sequenceGaps": gaps}
    log(phase="ag", artifacts=len(items), listingPages=last_page,
        seriesTracked=len(seq), seriesWithGaps=len(gaps))
    if not PROBE:
        (OUT / "ag-opinions.json").write_text(json.dumps(items), encoding="utf-8")
        (OUT / "ag-opinions-derivation.json").write_text(json.dumps(derivation, indent=1), encoding="utf-8")
    return derivation


if PHASE in ("eo", "all"):
    build_eo()
if PHASE in ("ag", "all"):
    build_ag()
log(completed=True, phase=PHASE, probe=PROBE, out=str(OUT))
