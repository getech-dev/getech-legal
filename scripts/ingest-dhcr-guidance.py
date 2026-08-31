#!/usr/bin/env python3
"""DHCR Operational Bulletins and Fact Sheets, into the corpus JSONL shape.

WHAT THIS IS, AND WHAT IT IS NOT. These are not law. A statute is enacted, a
regulation is promulgated; an Operational Bulletin is the agency's own statement
of how it will apply them, and a Fact Sheet is its explanation to the public.
Courts give such material weight, and a rent practitioner reaches for
Operational Bulletin 2024-2 on individual apartment improvements as readily as
for RSC 2522.4 — but weight is not force, and the distinction has to survive the
trip into the corpus.

SO EVERY ROW IS LABELLED, AND LABELLED WHERE THE MODEL READS IT. The rows carry
document_type 'agency-guidance', which open-us-law.ts turns into a
precedentialStatus of "agency guidance — interpretive, not binding law". That
field is part of the evidence block the synthesis model receives, alongside the
excerpt, so the guidance arrives already marked. Putting the label only in
`meta` would not do: meta is deliberately kept out of what the model reads, so a
bulletin would have reached it indistinguishable from the Code.

SOURCE. hcr.ny.gov, the agency's own site. Each document page 301-redirects
straight to its PDF — /operational-bulletin-2024-2 becomes
/system/files/documents/2024/10/operational-bulletin-2024-2_0.pdf — so the crawl
is one request per document with no HTML scraping at all. State agency work,
public domain.

NO \\b ANYWHERE IN THIS FILE, DELIBERATELY. Written through a Python heredoc, a
lone backslash-b becomes byte 0x08 in the file: the regex then matches a literal
backspace no line contains, silently classifies nothing, and renders invisibly
in every editor because a backspace erases the character before it on screen.
That has now cost this repository three separate debugging sessions. Word
boundaries here are spelled out as explicit character classes instead.

Requires pdftotext (poppler) on PATH.

Usage:
    ingest-dhcr-guidance.py --pages ob-pages.txt --kind bulletin --out ob.jsonl
    ingest-dhcr-guidance.py --pages fs-pages.txt --kind fact-sheet --out fs.jsonl
"""

import argparse
import json
import re
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
from pathlib import Path

BASE = "https://hcr.ny.gov"
AGENT = "getech-legal-research/1.0 (+legal research corpus; contact via repository owner)"

KINDS = {
    "bulletin": {
        "label": "DHCR Operational Bulletin",
        "act_prefix": "GUID_NY_DHCR_OB",
        # A bulletin number is digits and hyphens with an optional trailing
        # letter — 2024-2, 84-4-40, 90-2a — then an optional update/supplement
        # marker, then the slug's descriptive words. Without the trailing
        # letter, 90-2a fell through and the citation read "DHCR Operational
        # Bulletin operational-bulletin-90-2a-waiver-provision-useful-life".
        "number": re.compile(
            r"/operational-bulletin-(\d{2,4}(?:-\d+)*[a-z]?)"
            r"(?:-(update|supplement|supp\d*)-?(?:no-)?(\d+)?)?"
            r"(?:-[a-z].*)?$",
            re.I,
        ),
    },
    "fact-sheet": {
        "label": "DHCR Fact Sheet",
        "act_prefix": "GUID_NY_DHCR_FS",
        "number": re.compile(r"/fact-sheet-(\d+[a-z]?)(?:-.*)?$", re.I),
    },
}


def fetch(url, delay):
    time.sleep(delay)
    request = urllib.request.Request(url, headers={"User-Agent": AGENT})
    for attempt in range(3):
        try:
            with urllib.request.urlopen(request, timeout=120) as response:
                return response.read(), response.geturl()
        except urllib.error.HTTPError as error:
            if error.code == 404:
                return None, url
            time.sleep(delay * (attempt + 2))
        except Exception:
            time.sleep(delay * (attempt + 2))
    return None, url


def pdf_text(data):
    with tempfile.TemporaryDirectory() as tmp:
        pdf = Path(tmp) / "d.pdf"
        pdf.write_bytes(data)
        out = Path(tmp) / "d.txt"
        try:
            subprocess.run(["pdftotext", "-layout", str(pdf), str(out)],
                           check=True, capture_output=True, timeout=180)
        except Exception:
            return ""
        text = out.read_text(encoding="utf-8", errors="replace")
    text = text.replace("\f", "\n\n")
    text = re.sub(r"[ \t]{2,}", " ", text)
    text = re.sub(r"\n{3,}", "\n\n", text)
    return text.strip()


# Everything between a document's first line and its subject: the agency's
# letterhead. Skipping it matters more than it looks — section_title is weighted
# 'A' in the corpus search vector, so a bulletin titled "Andrew M. Cuomo Darryl
# C. Towns" is a bulletin nobody's query will reach, while one titled
# "INDIVIDUAL APARTMENT IMPROVEMENTS" answers the question it was written for.
LETTERHEAD = re.compile(
    r"^(?:"
    r"new york state|division of housing|office of rent administration|"
    r"homes and community renewal|governor|commissioner|acting commissioner|"
    r"gertz plaza|\d+[-\s].*(?:avenue|ave\.?|street|st\.?|plaza|boulevard)|"
    r"[a-z ]*,\s*(?:ny|new york)\s*\d{5}|"
    r"\(?replaces|\(?supersedes|\d+\s+pages?|page \d+|"
    r"web ?site|e-?mail|www\.|https?://|\(\d{3}\)|1-\d{3}-"
    r")",
    re.I,
)
# "Operational Bulletin 2024-2 (October 1, 2024)" and "FACT SHEET # 26" name the
# document rather than its subject, and both recur above the subject.
# "sheet" alone is here because a PDF line break can split "FACT SHEET # 45"
# across two lines, leaving "SHEET # 45" to masquerade as the subject.
NUMBER_LINE = re.compile(
    r"^(?:operational bulletin|fact ?sheet|sheet|supplement|update)"
    r"[\s#0-9a-z.()/,:-]*$",
    re.I,
)
# The letterhead's names line — "Andrew M. Cuomo Darryl C. Towns".
#
# Some bulletins set it in full capitals ("KATHY HOCHUL RUTHANNE VISNAUSKAS"),
# and matching all-caps by SHAPE cannot work: "INDIVIDUAL APARTMENT
# IMPROVEMENTS" has the same shape and is the subject of the most-used bulletin
# in rent practice. Loosening the pattern to catch the names swallowed five real
# titles. So the names are identified by what FOLLOWS them instead — the line
# beneath is always the roles, "Governor Commissioner" — which is positional
# evidence rather than a guess about capitalisation.
NAME_LINE = re.compile(
    r"^(?:[A-Z]\.?[a-z]*\.? ){1,3}[A-Z][a-z]+(?: [A-Z]\.?[a-z]*\.? ?){0,3}[A-Z][a-z]+$"
)
ROLES_LINE = re.compile(r"^\s*(?:governor|commissioner|acting commissioner)[\s/&,]*(?:commissioner)?\s*$", re.I)
# A line that is only digits, punctuation and spaces, or only a parenthetical.
ARTEFACT = re.compile(r"^(?:[\d\s.,/()–—-]+|\(.*\))$")


def document_title(text, fallback):
    """The document's own subject, past the letterhead."""
    lines = [" ".join(raw.split()) for raw in text.splitlines()[:40]]
    for index, line in enumerate(lines):
        if len(line) < 8:
            continue
        if NUMBER_LINE.match(line) or LETTERHEAD.match(line) or NAME_LINE.match(line):
            continue
        if ARTEFACT.match(line):
            continue
        # The names above "Governor Commissioner", in whatever case the
        # bulletin's letterhead happens to use.
        following = next((l for l in lines[index + 1:index + 3] if l), "")
        if ROLES_LINE.match(following):
            continue
        return line[:200]
    return fallback


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--pages", required=True, help="file of hcr.ny.gov paths, one per line")
    parser.add_argument("--kind", required=True, choices=sorted(KINDS))
    parser.add_argument("--out", required=True)
    parser.add_argument("--delay", type=float, default=2.0)
    args = parser.parse_args()

    kind = KINDS[args.kind]
    paths = [p.strip() for p in Path(args.pages).read_text(encoding="utf-8").splitlines() if p.strip()]
    written = 0
    skipped = 0
    seen = set()

    with open(args.out, "w", encoding="utf-8") as out:
        for path in paths:
            data, final = fetch(BASE + path, args.delay)
            if not data or not data.startswith(b"%PDF"):
                skipped += 1
                print(f"  {path}: not a PDF", file=sys.stderr)
                continue
            text = pdf_text(data)
            if len(text) < 200:
                # A guidance document that extracted to nothing is COUNTED, not
                # written: an empty bulletin in the corpus reads as a bulletin
                # that says nothing, which is a different claim entirely.
                skipped += 1
                print(f"  {path}: no extractable text", file=sys.stderr)
                continue

            match = kind["number"].search(path)
            number = match.group(1) if match else path.rsplit("/", 1)[-1]
            if match and args.kind == "bulletin" and match.group(2):
                number = f"{number} {match.group(2).title()}" + (f" {match.group(3)}" if match.group(3) else "")
            citation = f"{kind['label']} {number}" if args.kind == "bulletin" else f"{kind['label']} #{number}"
            act_id = f"{kind['act_prefix']}_{re.sub(r'[^0-9A-Za-z]+', '-', number)}"
            if act_id in seen:
                skipped += 1
                continue
            seen.add(act_id)

            out.write(json.dumps({
                "raw_text": text,
                "metadata": {
                    "act_id": act_id,
                    "citation": citation,
                    "citation_short": citation,
                    "state": "ny",
                    "jurisdiction": "US",
                    # Not 'regulation'. See the header: the label has to survive
                    # into what the model reads, and this is where it starts.
                    "document_type": "agency-guidance",
                    "title_code": None,
                    "title_name": "NYS Homes and Community Renewal — Office of Rent Administration",
                    "chapter": None,
                    "chapter_name": kind["label"],
                    "section_number": number,
                    "section_title": document_title(text, citation),
                    "display_path": f"NYS HCR / Office of Rent Administration / {citation}",
                    "act_status": "in_force",
                    "word_count": len(text.split()),
                    "source_url": final,
                    "last_amended_year": None,
                    "year": 2026,
                },
            }, ensure_ascii=False) + "\n")
            out.flush()
            written += 1
            print(f"  {citation}: {len(text.split())} words", file=sys.stderr)

    print(f"{written} documents, {skipped} skipped -> {args.out}", file=sys.stderr)


if __name__ == "__main__":
    main()
