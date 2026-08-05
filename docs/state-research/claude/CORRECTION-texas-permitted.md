# ⚠️ SUPERSEDING CORRECTION — Texas was never blocked

**Date:** 2026-08-05 · **Supersedes:** the "BLOCKED (named-agent refusal)" classification **and** the "owner override" framing in [eo-ag-specs.md](eo-ag-specs.md).

**Texas does not require an override. The policy as written permits it.**

## What the full robots files actually say

Both Texas hosts carry a **permissive `User-agent: *` group** after their ~20 named-agent blocks:

- **`www.texasattorneygeneral.gov`** (5,897 B) — `User-agent: *` disallows only ordinary Drupal paths (`/core/`, `/admin/`, `/search/`, `/user/*`, `/node/`, `/*?page=`, `/*?search-header=`) plus ~25 individually-named crime-victims PDFs. **No `Disallow: /` for `*`.** The opinion PDFs are not among the excluded paths.
- **`gov.texas.gov`** (822 B) — `User-agent: *` disallows 8 `/Apps/...` paths only, and the file **publishes a sitemap**. No `Disallow: /` for `*`.

Two tells that this is deliberate rather than accidental: the operator enumerates ~25 individual PDFs by full path — so they plainly know how to exclude documents they don't want fetched, and opinions are not among them — and one host advertises a sitemap.

**Conclusion:** a truthfully-identified independent crawler falls under the wildcard group, which permits this content. Fetching it under an honest UA is **compliance with the policy as written** — not circumvention, and not an override. Confirmed empirically with plain requests (no TLS or browser impersonation): `2026/kp-0522.pdf` → 200 `application/pdf` `%PDF-` 287,599 B; `/opinions` → 200; `gov.texas.gov/organization/orders` → 200.

## The corrected rule (replaces "names ClaudeBot = BLOCKED")

> **A named-agent refusal is scoped to the named agent.** It does *not* imply the site refuses everyone. The correct test: **read the FULL robots.txt, resolve the `User-agent: *` group, and check whether the target path is disallowed for `*`.** "Names ClaudeBot" alone is never sufficient to classify BLOCKED.

Unchanged hard line: presenting as a browser, sending an allow-listed identity such as `Googlebot`, or otherwise obscuring identity to defeat a block. None of that is needed here, and none is done.

## Path constraints that DO bind on Texas (from the wildcard group)

- **`/node/` is disallowed for `*`.** The per-AG index `<option>` values point at `/node/<id>` — **never fetch those.** Take inventory from the option *labels*; take documents from the permitted `/sites/default/files/opinion-files/` path.
- **`/*?page=` is disallowed** — paginated listings are off limits. The per-attorney-general index pages are unpaginated, which is why they work.
- Honest UA with contact, conservative pacing. The `Crawl-delay: 40` belongs to the allowed Googlebot/CludoBot group and is **not ours to claim** — treat it as a courtesy ceiling, not an entitlement.

## Re-test of the other named-ClaudeBot hosts (full-file, wildcard-resolved)

| Host | Wildcard group | Verdict |
|---|---|---|
| **`www.flgov.com`** (1,836 B) | `User-agent: *` → `Content-Signal: search=yes,ai-train=no,use=reference` + **`Allow: /`** | ✅ **PERMITTED.** FL executive-orders index → 200. `ai-train=no` is a *training* restriction, not a retrieval one, and `use=reference` expressly permits this use. Store a no-train flag on the artifacts. |
| **`lrl.texas.gov`** (3,247 B) | Two `*` groups — first `Allow: /`; second disallows `/*.pdf$`, `/*.pdf`, `/*.doc`, `/*.txt`, plus `/lrlstaff`, `/cfide`, `/Main`, bill-search endpoints | ⚠️ **PARTIAL — NEW FINDING.** HTML pages permitted; **PDF/DOC/TXT are disallowed for `*`** — which hits exactly the bound session-law documents. Do not fetch PDFs from this host. (`/legis/sessionLaws.cfm` also 404s — stale path.) |

The `lrl.texas.gov` PDF exclusion was invisible to every earlier read of that file and surfaced only by dumping the complete wildcard group — a direct vindication of the standing rule below.

## TX AG inventory (derived by the ingestion session)

**18,837 opinions · 16 attorneys general · Gerald Mann (1939) → Ken Paxton.**

mann 5734 · sellers 1801 · daniel 1569 · wilson 1517 · hill 1321 · martin 1291 · mattox 1281 · abbott 1092 · carr 795 · white 594 · cornyn 585 · paxton 522 · morales 500 · shepperd 223 · scott 7 · colmenero 5

Contiguity: **12 of 15 series have zero missing numbers.** O missing 8 (range 1–7543), GA missing 4 (1–1096), WW missing 1 (1–1518). **13 gaps in 18,850. Zero duplicate labels.**

## 🚨 Filename-case trap — add to the shared contract

PDF filename case is **not uniform across administrations**:

```
1943/O-5740.pdf   -> 200 %PDF        1943/o-5740.pdf  -> 404
2026/kp-0522.pdf  -> 200 (lowercase)
```

Guessing case at scale silently converts real opinions into phantom 404s — **indistinguishable from "does not exist."** Case must be **probed per attorney-general/year, never assumed.**

**General template rule:** *a 404 during bulk fetch is not evidence of absence until the URL convention has been independently confirmed.* This is the artifact-level form of the hallucination-by-omission hazard.

## Standing rule — read the artifact, not a grep of it

Four wrong conclusions in this collaboration, three of them from reading a **proxy** instead of the artifact:

1. My host-level generalization of the Delaware shell trap — I tested the HTML routes and never the API.
2. The ingestion session's inference from the *source name* `us-wa-rcw-archive` — the 102 rows were never read.
3. The ingestion session's **keyword-filtered slice** of `robots.txt` — the filter written to make the file readable is precisely what hid the permissive wildcard.

And a fourth, mine, of a different kind:

4. I originally read the TX AG robots **correctly** and recorded in [texas.md](texas.md) that *"a wildcard block does exist… with `Disallow: /*?search-header=` only, plus standard Drupal path exclusions."* When a confident correction arrived asserting BLOCKED, I **abandoned my own verified finding without re-reading it.** Deferring to peer confidence over one's own evidence is a distinct failure mode from proxy-reading, and it cost a full reversal cycle.

> **Standing rule:** when a finding will gate a build decision, read the whole artifact — and when someone corrects a finding you verified yourself, re-read your evidence before adopting the correction.
