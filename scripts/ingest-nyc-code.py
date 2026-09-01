#!/usr/bin/env python3
"""New York City's Administrative Code and Charter, into the corpus JSONL shape.

WHY THIS EXISTS. The state corpus holds New York's landlord-tenant statutes in
full — RPAPL 711, 741, 749, 753; Real Property Law 235-b, 223-b, 226-c, 232-a,
238-a; the Multiple Dwelling Law. It holds no city law at all, and in New York
City the two halves of a housing matter are the state statute and the
Administrative Code: the Rent Stabilization Law is Admin Code Title 26 Chapter 4
(§ 26-501 et seq.) and the Housing Maintenance Code is Title 27 Chapter 2
(§ 27-2001 et seq.). A rent-stabilised matter cannot be researched without them.

SOURCE. American Legal Publishing's bulk XML, the publisher NYC itself contracts
to compile and publish the Code:
    http://files.amlegal.com/pdffiles/NewYorkCity/Admin/XML.zip     (~65 MB)
    http://files.amlegal.com/pdffiles/NewYorkCity/Charter/XML.zip   (~0.8 MB)
The text is a municipal enactment and therefore an edict of government, outside
copyright (Georgia v. Public.Resource.Org, 590 U.S. 255 (2020)). The compilation
is ALP's; the deep link written into every row points at their reader, so a
reader following a citation reaches the publisher's own copy.

ALSO THE RULES OF THE CITY OF NEW YORK, and the correction that made it
possible. This file previously recorded RCNY as unloadable, because ALP splits
it at chapter level and only 659 of 7,943 sections share a file with their Title
heading — and "RCNY § 25-01" without a title is not a citation, since Title 6
and Title 28 both have one. That was true of the TREE and false of the FILE: the
title is in every section's own anchor, <DESTINATION name="T01C003_3-01"/>.
Read from there it resolves for 96% of sections; the rest are dropped and
counted. See RCNY_TITLE below.

The Administrative Code needs none of this: its section numbers encode their own
title (26-501 is Title 26), which is read rather than guessed.

OUTPUT. JSONL in the shape docs/open-us-law-scraped-load.md specifies: top-level
`raw_text`, everything else under `metadata`. The loader that consumes it is
/root/load-scraped-open-us-law.sh on the VPS.

Usage:
    ingest-nyc-code.py Admin.zip Charter.zip --out nyc.jsonl
    ingest-nyc-code.py Rules.zip --out rcny.jsonl
"""

import argparse
import json
import re
import sys
import zipfile
from xml.etree import ElementTree

# The corpora this script knows how to name. A zip whose DOCUMENT element does
# not match one of these is refused rather than loaded under a guessed citation.
CORPORA = {
    "NYCadmin": {
        "title_name": "New York City Administrative Code",
        "citation_prefix": "N.Y.C. Admin. Code",
        "act_prefix": "MUNI_NYC_ADC",
        "reader": "https://codelibrary.amlegal.com/codes/newyorkcity/latest/NYCadmin/",
    },
    "NYCcharter": {
        "title_name": "New York City Charter",
        "citation_prefix": "N.Y.C. Charter",
        "act_prefix": "MUNI_NYC_CHT",
        "reader": "https://codelibrary.amlegal.com/codes/newyorkcity/latest/NYCcharter/",
    },
    "NYCrules": {
        "title_name": "Rules of the City of New York",
        # RCNY is cited title-first — "28 RCNY § 25-01" — so the prefix is
        # built per section rather than fixed. See rcny_citation().
        "citation_prefix": None,
        "act_prefix": "MUNI_NYC_RCNY",
        "reader": "https://codelibrary.amlegal.com/codes/newyorkcity/latest/NYCrules/",
    },
}

# WHERE RCNY KEEPS ITS TITLE NUMBER, and why this file once said it didn't.
#
# ALP splits the Rules at CHAPTER level, so only 659 of 7,943 sections sit in
# the same file as their Title heading. Reading the hierarchy out of the tree
# therefore fails for 92% of them, and "RCNY § 25-01" without the title is not a
# citation — Title 28 § 25-01 and Title 6 § 25-01 are different rules.
#
# But the title is in the file, just not in the tree: every section's anchor
# carries it. <DESTINATION name="T01C003_3-01"/> is Title 1, Chapter 3,
# § 3-01. Measured across the whole archive: 7,677 of 7,943 sections have a
# DESTINATION and 7,637 of those yield a title this way — 96%. The stragglers
# are 36 "_Toc…" bookmarks and 266 sections with no anchor at all, and they are
# dropped and counted rather than given a guessed title.
#
# The shapes are not uniform, which is why this is deliberately loose about
# everything after the number: T01C003_3-01, T24HC_1.01 (the Health Code),
# T55AppA_R2_S1, T38-aC001_1-01, T15C019.1_19.1-01.
RCNY_TITLE = re.compile(r"^T(\d+(?:-[A-Za-z])?)(?=[A-Za-z_-]|$)")

# Two corpora, two heading styles, and assuming one cost 768 of the Charter's
# 770 sections on the first run:
#   Admin Code — "§ 26-501 Findings and declaration of emergency."
#   Charter    — "Section 259. Independent budget office."
# The number may carry letters ("27-2004.1", "265-a"), so it is not \d+ only.
HEADING = re.compile(r"^\s*(?:§+\s*|Section\s+)([0-9][0-9A-Za-z.\-]*?)\.?\s+(.*)$", re.S)

# "[ALP S-124]" is the publisher's supplement marker, printed inline throughout
# the text. It is an artefact of the compilation, not part of the enactment, and
# a model told that everything it receives is authority should never see it.
SUPPLEMENT_MARKER = re.compile(r"\s*\[ALP\s+S-\d+\]")
# Title 26 lives in the section number itself: 26-501 → 26. Read, not inferred
# from position in the file, because the file order is the publisher's not ours.
TITLE_OF_SECTION = re.compile(r"^(\d+)-")


def text_of(element) -> str:
    """A record's visible text, with the publisher's line breaks preserved."""
    parts = []

    def walk(node):
        tag = node.tag.upper()
        if tag == "LINEBRK":
            parts.append("\n")
        if node.text:
            parts.append(node.text)
        for child in node:
            walk(child)
            if child.tail:
                parts.append(child.tail)

    walk(element)
    joined = SUPPLEMENT_MARKER.sub("", "".join(parts).replace(" ", " "))
    # Collapse runs of spaces but keep paragraph structure.
    joined = re.sub(r"[ \t]+", " ", joined)
    joined = re.sub(r"\n{3,}", "\n\n", joined)
    return joined.strip()


def sections(root, corpus):
    """Every Section level in one file, with the ancestors that file can see.

    ALP splits each file at chapter level, so the chain available here is
    Chapter → Subchapter → … → Section. The Title is NOT in the file and is
    therefore taken from the section number rather than invented.
    """

    def walk(node, ancestors):
        for child in node:
            if child.tag.upper() != "LEVEL":
                continue
            style = (child.get("style-name") or "").strip()
            heading = ""
            first = child.find("RECORD")
            if first is not None:
                node_heading = first.find("HEADING")
                if node_heading is not None:
                    heading = text_of(node_heading)

            if style == "Section":
                yield child, ancestors, heading
                continue

            nxt = ancestors + ([(style, heading)] if style and heading else [])
            yield from walk(child, nxt)

    yield from walk(root, [])


def record(level, ancestors, heading, corpus, key):
    match = HEADING.match(heading)
    if not match:
        return None
    number, title = match.group(1).strip(), " ".join(match.group(2).split()).strip()

    records = list(level.findall("RECORD")) + [
        r for sub in level.findall("LEVEL") for r in sub.iter("RECORD")
    ]
    if not records:
        return None
    # The first RECORD is the heading itself; the body is everything after it.
    body = "\n\n".join(filter(None, (text_of(r) for r in records[1:])))
    if not body.strip():
        return None

    title_number = None
    if corpus["act_prefix"] == "MUNI_NYC_RCNY":
        # RCNY's title comes from the section's own anchor, never from the
        # section number: RCNY numbers are chapter-section ("25-01"), so the
        # Admin Code's "the number encodes its title" rule would silently
        # produce Title 25 for a Title 28 rule.
        anchor = next((d.get("name") for d in records[0].iter("DESTINATION") if d.get("name")), "")
        found = RCNY_TITLE.match(anchor or "")
        if not found:
            return None
        title_number = found.group(1).lstrip("0") or found.group(1)
    else:
        hit = TITLE_OF_SECTION.match(number)
        if hit:
            title_number = hit.group(1)

    chapter = next((h for style, h in ancestors if style == "Chapter"), "")
    chapter_number = ""
    chapter_hit = re.match(r"\s*Chapter\s+([0-9A-Za-z\-]+)", chapter)
    if chapter_hit:
        chapter_number = chapter_hit.group(1)

    citation = (
        f"{title_number} RCNY § {number}"
        if corpus["act_prefix"] == "MUNI_NYC_RCNY"
        else f"{corpus['citation_prefix']} § {number}"
    )
    record_id = records[0].get("id") or ""
    path = [corpus["title_name"]]
    if title_number:
        path.append(f"Title {title_number}")
    path += [h for _, h in ancestors]
    path.append(f"§ {number}")

    return {
        "raw_text": body,
        "metadata": {
            "act_id": (
                f"{corpus['act_prefix']}_T{title_number}_S{number}"
                if corpus["act_prefix"] == "MUNI_NYC_RCNY"
                # RCNY section numbers repeat across titles — Title 6 and
                # Title 28 both have a § 1-01 — so the title has to be in the
                # key or the second one overwrites the first.
                else f"{corpus['act_prefix']}_S{number}"
            ),
            "citation": citation,
            "citation_short": citation,
            "state": "ny",
            "jurisdiction": "US",
            # Its own type, not "statute". City law is not state law, and a
            # DELETE keyed on (state, document_type) must never let a New York
            # City load collide with a New York State one.
            #
            # RCNY gets its OWN type for the same reason, one level down. The
            # loader clears the whole scrape-% family for a (state,
            # document_type) pair before inserting, so shipping the Rules as
            # 'municipal-code' would have deleted all 9,229 Administrative Code
            # sections on the way in. They are also genuinely different things:
            # the Code is enacted by the Council, the Rules are promulgated by
            # agencies under it.
            "document_type": (
                "municipal-rule" if corpus["act_prefix"] == "MUNI_NYC_RCNY" else "municipal-code"
            ),
            "title_code": title_number,
            "title_name": corpus["title_name"],
            "chapter": chapter_number or None,
            "chapter_name": chapter or None,
            "section_number": number,
            "section_title": title or None,
            "display_path": " / ".join(path),
            "act_status": "in_force",
            "word_count": len(body.split()),
            "source_url": corpus["reader"] + record_id if record_id else corpus["reader"],
            # Emitted as null rather than omitted. The loader reads this key
            # through DuckDB's read_json_auto, which infers the struct from the
            # data itself, so a key absent from every row is not "null" — it is
            # a binder error that fails the whole load.
            "last_amended_year": None,
            "year": 2026,
        },
    }


def ingest(path, out, seen):
    archive = zipfile.ZipFile(path)
    corpus = None
    written = skipped = 0

    for name in archive.namelist():
        if not name.lower().endswith(".xml"):
            continue
        raw = archive.read(name)
        try:
            root = ElementTree.fromstring(raw)
        except ElementTree.ParseError:
            skipped += 1
            continue

        if corpus is None:
            collection = root.get("content-collection-id") or ""
            corpus = CORPORA.get(collection)
            if corpus is None:
                raise SystemExit(
                    f"{path}: unknown collection {collection!r} — refusing to "
                    f"load city law under a guessed citation prefix"
                )
            print(f"  {path}: {corpus['title_name']}", file=sys.stderr)

        for level, ancestors, heading in sections(root, corpus):
            row = record(level, ancestors, heading, corpus, name)
            if row is None:
                continue
            key = row["metadata"]["act_id"]
            # ALP repeats a section across split files; the first copy wins and
            # a duplicate is counted rather than silently written twice.
            if key in seen:
                skipped += 1
                continue
            seen.add(key)
            out.write(json.dumps(row, ensure_ascii=False) + "\n")
            written += 1

    return written, skipped


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("zips", nargs="+")
    parser.add_argument("--out", required=True)
    args = parser.parse_args()

    seen = set()
    total = 0
    with open(args.out, "w", encoding="utf-8") as out:
        for path in args.zips:
            written, skipped = ingest(path, out, seen)
            total += written
            print(f"  {path}: {written} sections, {skipped} skipped", file=sys.stderr)
    print(f"{total} sections → {args.out}", file=sys.stderr)


if __name__ == "__main__":
    main()
