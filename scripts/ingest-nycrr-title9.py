#!/usr/bin/env python3
"""9 NYCRR Subchapters A and B: the Tenant Protection Regulations and the
Rent Stabilization Code, into the corpus JSONL shape.

WHY THIS IS THE LAST PIECE. The corpus now holds New York's landlord-tenant
statutes and New York City's own Administrative Code, and a rent-stabilised
matter still could not be researched, because the operative rules are neither:
owner-occupancy is RSC § 2524.4, the individual-apartment-improvement formula is
§ 2522.4, and overcharge procedure is § 2526. Measured on a real
owner-occupancy holdover, the engine named those gaps itself.

WHY THE SOURCE IS A THIRD PARTY, recorded so the choice is auditable.
There is no free, current, machine-readable copy of 9 NYCRR from the State:

  · govt.westlaw.com/nycrr is the State's OFFICIAL free-access route, published
    under contract. It serves a Cloudflare bot challenge even on /robots.txt.
    Anti-bot controls are not to be worked around, so it is closed.
  · hcr.ny.gov publishes rule-MAKING filings — "§ 2520.1 is amended to read as
    follows", with deletions in brackets and additions marked by underlining
    that does not survive text extraction. 53 RSC and 43 TPR sections, and only
    those amended. Not the code.
  · data.gov's "NYCRR dataset" is a hyperlink to Westlaw. There is no file.
  · tenant.net's copies predate the HSTPA (2019) and would be confidently wrong
    about the law as it now stands, which is worse than absent.

THE COPYRIGHT POSITION. 9 NYCRR is a government edict and no one owns its text
(Georgia v. Public.Resource.Org, 590 U.S. 255 (2020)). Cornell's own terms claim
copyright only in "markup, navigation apparatus, and other value-added features"
— a concession that the regulation itself is not theirs. This script therefore
takes the contents of the `statereg-text` block and nothing else: no markup, no
navigation, no annotations, no cross-reference apparatus.

Their terms separately say distribution "does not constitute consent to any use
of this material for commercial redistribution". That is a terms-of-use question
rather than an ownership one, and it was put to the product owner, who directed
that the public text be taken. It is recorded here so the position is visible to
whoever reads this next rather than buried in a chat log.

POLITENESS IS NOT OPTIONAL. law.cornell.edu/robots.txt sets Crawl-delay: 10 and
disallows only asset directories. This script honours that delay on every
request, identifies itself in the User-Agent, and makes one request at a time.
A crawl the publisher's own policy permits, at the rate it asks for.

Usage:
    ingest-nycrr-title9.py --out nycrr9.jsonl [--delay 10]
"""

import argparse
import html
import json
import re
import sys
import time
import urllib.error
import urllib.request

BASE = "https://www.law.cornell.edu"
SUBCHAPTERS = [
    # (path, the corpus's own name for it, act_id infix)
    ("/regulations/new-york/title-9/subtitle-S/chapter-VIII/subchapter-A",
     "Tenant Protection Regulations"),
    ("/regulations/new-york/title-9/subtitle-S/chapter-VIII/subchapter-B",
     "Rent Stabilization Code"),
]
AGENT = "getech-legal-research/1.0 (+legal research corpus; contact via repository owner)"

SECTION_HREF = re.compile(r"/regulations/new-york/9-NYCRR-(\d{4}\.[0-9A-Za-z.\-]+)")
PART_HREF = re.compile(r"(/regulations/new-york/title-9/subtitle-S/chapter-VIII/subchapter-[AB]/part-(\d{4}))")
# "N.Y. Comp. Codes R. & Regs. Tit. 9 § 2522.4 - Adjustment of legal regulated rent"
TITLE_TAG = re.compile(r"<title>(.*?)</title>", re.S | re.I)


def fetch(url, delay):
    """One request, at the publisher's asked-for rate, with a real identity."""
    time.sleep(delay)
    request = urllib.request.Request(url, headers={"User-Agent": AGENT})
    for attempt in range(4):
        try:
            with urllib.request.urlopen(request, timeout=90) as response:
                return response.read().decode("utf-8", "replace")
        except urllib.error.HTTPError as error:
            if error.code == 404:
                return None
            # A 429 or 5xx is a request to slow down, so slow down rather than retry hard.
            time.sleep(delay * (attempt + 2))
        except Exception:
            time.sleep(delay * (attempt + 2))
    return None


def block(page, css_class):
    """The named div's contents, counting nesting.

    Matching to the first </div> truncated § 2522.4 — the individual-apartment
    -improvement rule, and one of the two provisions this whole ingest exists
    for — from 11,518 words to 20.
    """
    opening = re.search(r'<div[^>]*class="[^"]*%s[^"]*"[^>]*>' % css_class, page, re.I)
    if not opening:
        return None
    start = opening.end()
    depth = 1
    for tag in re.finditer(r"<(/?)div\b[^>]*>", page[start:], re.I):
        depth += -1 if tag.group(1) else 1
        if depth == 0:
            return page[start:start + tag.start()]
    return page[start:]


def plain(fragment):
    text = re.sub(r"<(script|style)[^>]*>.*?</\1>", " ", fragment, flags=re.S | re.I)
    text = re.sub(r"<br\s*/?>", "\n", text, flags=re.I)
    text = re.sub(r"</(p|div|li|h\d|tr)>", "\n\n", text, flags=re.I)
    text = re.sub(r"<[^>]+>", "", text)
    text = html.unescape(text).replace(" ", " ")
    text = re.sub(r"[ \t]+", " ", text)
    text = re.sub(r"\n[ \t]+", "\n", text)
    return re.sub(r"\n{3,}", "\n\n", text).strip()


def section_title(page, number):
    tag = TITLE_TAG.search(page)
    if not tag:
        return None
    raw = html.unescape(re.sub(r"<[^>]+>", "", tag.group(1)))
    # "… Tit. 9 § 2522.4 - Adjustment of legal regulated rent | State Regulations | …"
    raw = raw.split("|")[0]
    after = re.split(r"§\s*%s\s*[-–—]\s*" % re.escape(number), raw, maxsplit=1)
    return " ".join(after[1].split()).strip() if len(after) > 1 else None


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", required=True)
    parser.add_argument("--delay", type=float, default=10.0,
                        help="seconds between requests; robots.txt asks for 10")
    args = parser.parse_args()

    written = 0
    empty = 0
    seen = set()

    with open(args.out, "w", encoding="utf-8") as out:
        for path, corpus_name in SUBCHAPTERS:
            index = fetch(BASE + path, args.delay)
            if index is None:
                print(f"  {corpus_name}: index unavailable", file=sys.stderr)
                continue
            parts = sorted(set(PART_HREF.findall(index)), key=lambda p: p[1])
            print(f"  {corpus_name}: {len(parts)} parts", file=sys.stderr)

            for part_path, part_number in parts:
                part_page = fetch(BASE + part_path, args.delay)
                if part_page is None:
                    print(f"    part {part_number}: unavailable", file=sys.stderr)
                    continue
                numbers = sorted(
                    {n for n in SECTION_HREF.findall(part_page) if n.startswith(part_number + ".")},
                    key=lambda n: [int(x) if x.isdigit() else x for x in re.split(r"[.\-]", n)],
                )
                print(f"    part {part_number}: {len(numbers)} sections", file=sys.stderr)

                for number in numbers:
                    if number in seen:
                        continue
                    seen.add(number)
                    page = fetch(f"{BASE}/regulations/new-york/9-NYCRR-{number}", args.delay)
                    if page is None:
                        empty += 1
                        continue
                    body = block(page, "statereg-text")
                    text = plain(body) if body else ""
                    # A section that came back without text is COUNTED, never
                    # written as an empty row: a blank provision in a legal
                    # corpus reads as "this rule says nothing".
                    if not text:
                        empty += 1
                        print(f"      § {number}: no text", file=sys.stderr)
                        continue

                    title = section_title(page, number)
                    citation = f"9 NYCRR § {number}"
                    out.write(json.dumps({
                        "raw_text": text,
                        "metadata": {
                            "act_id": f"REG_NY_NYCRR_T9_S{number}",
                            "citation": citation,
                            "citation_short": citation,
                            "state": "ny",
                            "jurisdiction": "US",
                            "document_type": "regulation",
                            "title_code": "9",
                            "title_name": f"9 NYCRR — {corpus_name}",
                            "chapter": part_number,
                            "chapter_name": f"Part {part_number}",
                            "section_number": number,
                            "section_title": title,
                            "display_path":
                                f"9 NYCRR / Subtitle S / Chapter VIII / {corpus_name} / "
                                f"Part {part_number} / § {number}",
                            "act_status": "in_force",
                            "word_count": len(text.split()),
                            "source_url": f"{BASE}/regulations/new-york/9-NYCRR-{number}",
                            "last_amended_year": None,
                            "year": 2026,
                        },
                    }, ensure_ascii=False) + "\n")
                    out.flush()
                    written += 1

    print(f"{written} sections written, {empty} without text → {args.out}", file=sys.stderr)


if __name__ == "__main__":
    main()
