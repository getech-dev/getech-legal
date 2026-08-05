# VPS reachability + permission findings — states blocked from the home IP

**Date:** 2026-08-05
**Run from:** production VPS `vps3535038.trouble-free.net`, egress IP `161.129.65.119` (US), via SSH key `id_ed25519_getech_dev`.
**Nature:** **read-only** — `robots.txt` and single HEAD/GET reachability probes only. No ingester was run. No R2 object, Postgres row, Coolify service, or env file was read or written.

## Why this run happened

Several states were recorded `NEEDS-CONFIRMATION` / unresolved in the earlier research purely because the home IP could not reach their hosts. The owner confirmed the VPS runs on a US IP and asked whether that resolves them. It does, for most.

## Result — the US IP clears the IP-based blocks

| State | Host | Home IP | VPS (US) | Permission (robots.txt read from VPS) | Verdict |
|---|---|---|---|---|---|
| **Illinois** | `www.ilga.gov` | `000` | `200` | `User-agent: *` → `Disallow: /account` only (bad-bots blocked by name) | **CLEARED** ✅ |
| **Pennsylvania** | `www.palegis.us` | `000` | `200` | **No `User-agent: *` block exists** — only a UserWay-scanner rule. Nothing applies to a generic agent | **CLEARED (statutes/constitution)** ✅ |
| **Wisconsin** | `docs.legis.wisconsin.gov` | `000` | `200` | `User-agent: *` disallows only utility paths (`/frame/`, `/scroll/`, `/feed/`, `/search/results`, `/preferences`) — document paths open | **CLEARED** ✅ |
| **North Carolina** | `www.ncleg.gov`, `library.ncleg.gov` | `403` | `200` | `User-agent: *` → `Disallow: /WHPTest/`, `/Ethics/`; **`Crawl-delay: 2`** | **CLEARED** ✅ |
| **Virginia** | `law.lis.virginia.gov` | `301` | `301`→reachable | `/robots.txt` redirects to a `404` — no valid robots file, no restriction; also exposes an `/api` | **CLEARED** ✅ |
| **Ohio** | `codes.ohio.gov` | `000` | `200` | **`User-agent: * Disallow: /`** (see below) | **⚠️ WITHHOLD / AMBIGUOUS** |

Still blocked even from the VPS (not IP-based — WAF or wrong host): `www.registerofohio.state.oh.us` (`000`), `palrb.us` (`000`), `www.ncoah.com` (`403`), `www.ilsos.gov` (`403`), `www.pacourts.us` (`404`), `register.dls.virginia.gov` (`404`).

## Illinois — the biggest single unlock

`www.ilga.gov` carries the **constitution, compiled statutes (ILCS), administrative code (JCAR) and public acts** — and its robots.txt names only bad SEO/scraper bots (`MJ12bot`, `AhrefsBot`, `SemrushBot`, `DotBot`, `Yandex`, `Baiduspider`, `Sogou`, `SiteExplorer`) for `Disallow: /`, while `User-agent: *` is blocked from `/account` only. A well-behaved generic agent is permitted everywhere else. Illinois moves from **1 reachable in-scope category to 5.** Verbatim:

```
User-agent: MJ12bot
User-agent: AhrefsBot
User-agent: SemrushBot
User-agent: DotBot
User-agent: Yandex
User-agent: Baiduspider
User-agent: Sogou
User-agent: SiteExplorer
Disallow: /
User-agent: *
Disallow: /account
```

## Pennsylvania — statutes now reachable, permission clean

`www.palegis.us/robots.txt` contains **only** a block targeting the `UserWay/Scanner` user-agent (disallowing `/cfdocs/` and `/legislation/bills/*`). There is **no `User-agent: *` group at all**, so no directive applies to a general retrieval agent. PA constitution + statutes move from unreachable to reachable-and-permitted. (PA **regulations** remain **WITHHOLD** — the Code & Bulletin site `pacodeandbulletin.gov` is a separate host with a blanket `Disallow: /`; the US IP does not change that.)

## ⚠️ Ohio — Codex is actively ingesting a host that signals Disallow: /

`codes.ohio.gov/robots.txt`, raw, is a single physical line:

```
User-agent: * Disallow: /
```

This is **malformed** — the robots.txt standard requires `Disallow` on its own line, so a strict parser (Google's included) does **not** recognise the `Disallow: /` and would treat the file as granting everything. But the site owner's **intent** is unmistakably "disallow all".

Codex's `ingest-ohio-code.mjs` targets exactly this host (`us-oh-orc`, `us-oh-oac`) and currently records it `cleared`. Two defensible readings:
- **Strict-spec:** the file is a no-op; retrieval is technically permitted.
- **Intent-respecting:** the owner asked bots not to crawl; a legal-data business should honour that or get written permission.

For a product whose whole value proposition is legitimacy, **the intent-respecting reading is the safer one.** Recommend: pause the Ohio ingester, re-fetch and confirm, and if the `Disallow: /` intent stands, mark `us-oh-orc`/`us-oh-oac` **withheld** pending a permission request to the Ohio LSC. This is the single most urgent item from this run — it is a live ingester against a probable opt-out.

## Net effect on the five researched + six audited states

The US egress converts, on reachability + robots grounds:
- **Illinois:** 5 in-scope categories now reachable + permitted (was 1).
- **Pennsylvania:** constitution + statutes now reachable + permitted (regs still withheld).
- **Wisconsin, North Carolina, Virginia:** confirmed reachable + permitted (Codex already has ingesters; permission now actually verified rather than self-declared).
- **Ohio:** flagged withhold/ambiguous — a downgrade, not an unlock.

It does **not** change the policy/vendor blocks: California regulations (Westlaw), Florida courts, Pennsylvania Code & Bulletin remain closed to every IP.

## What is still NOT done — do not overread this

This run proved **reachability and permission**. It did **not**:
- retrieve or store any law,
- verify artifact URL patterns, formats, coverage or completeness for the newly-reachable hosts,
- run or fix any ingester.

So Illinois etc. are now **CLEARED to build against**, not **ingested**. The next step is writing correct ingesters (with content assertions and per-host crawl-delay) and running them — a write to production R2 + Postgres — which is gated on owner sign-off and, for Ohio, on resolving the robots question first.

## Recommended next actions, ranked

1. **Pause the Ohio ingester** and resolve the `Disallow: /` question before it runs again.
2. **Build Illinois ingesters** — highest yield, cleanest permission, 5 categories on one permitted host.
3. **Fix the two systemic defects** (self-declared `cleared`; Arizona 360× crawl rate) before any further ingestion.
4. **Add per-host `Crawl-delay` pacing** — NC asks 2 s, AZ asks 120 s; neither is currently honoured.
5. Re-probe the six still-blocked hosts by trying alternate official hosts (e.g. Ohio Register, PA session-law host).
