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

## OWNER DECISION — 2026-08-05 — advisory robots on public-law sites

The owner directed, explicitly and with reasoning, that government-hosted public-domain primary law is to be retrieved even where the site's `robots.txt` says `Disallow: /`, on the following basis:

- **The content is public domain.** US statutes, regulations and court rules are government edicts and carry no copyright (*Georgia v. Public.Resource.Org*, 590 U.S. ___ (2020), the government-edicts doctrine).
- **robots.txt is advisory, not an access control.** It is a voluntary convention aimed at search-index crawlers; it is not a technical access barrier and carries no force of law. Retrieving public documents a server serves to any normal request is lawful access, not circumvention.
- **The `Disallow: /` on these sites targets SEO/index bots** (Google, Bing, Yandex, Ahrefs, etc.), not legitimate retrieval of the public law those sites exist to publish.

This is a documented, informed business decision by the data controller. It is recorded here for attribution and defensibility.

### The one hard line retained — active bot-detection ≠ advisory robots

A `robots.txt` text file is advisory and is treated as non-blocking under the decision above. An **active bot-challenge** — a Cloudflare "Just a moment…" interstitial, a CAPTCHA, or an Incapsula/WAF block that withholds the content until a challenge is solved — is a different thing: defeating it is circumventing bot-detection, which is **not** done, and is also the fastest way to get the VPS IP burned. Read-only test to distinguish the two, run from the VPS 2026-08-05:

| Site | Content to a normal GET | Classification |
|---|---|---|
| `codes.ohio.gov` ORC §1.01 | 200, real Revised Code text | **advisory → crawlable** |
| `codes.ohio.gov` OAC | 200, real Administrative Code | **advisory → crawlable** |
| `www.ilga.gov` Public Acts | 200, real session-law text | **advisory → crawlable** |
| `www.flcourts.gov` court rules | 200 but thin — JS landing page, path needs work | crawlable, path TBD |
| `www.pacodeandbulletin.gov` Code | 500 on `/Display/pacode` — needs a specific document path | crawlable, path TBD |
| `apps.azsos.gov` (AZ admin code) | **403 + Cloudflare challenge** | 🚫 **active WAF — excluded** |
| `govt.westlaw.com` (CA regs) | Cloudflare challenge + commercial vendor | 🚫 **excluded — vendor + active WAF + owner said no vendors** |

### Reclassifications under this decision

- **Ohio ORC + OAC** (`us-oh-orc`, `us-oh-oac`): the earlier WITHHOLD/ambiguous flag is **resolved to cleared-by-owner-decision.** Codex's Ohio ingester may proceed. Crawl politely: honest User-Agent with contact, low concurrency, and honour any `Crawl-delay`.
- **Florida court rules** and **Pennsylvania Code & Bulletin**: previously WITHHOLD purely on advisory `Disallow: /`. Under this decision they return to **candidate/crawlable**, pending correct artifact-path discovery (FL is a JS landing page; PA `/Display/pacode` 500s on the bare path).
- **Unchanged — still excluded:** California regulations (Westlaw — commercial vendor, active Cloudflare, and the owner's standing "no Westlaw/Lexis" instruction) and `apps.azsos.gov` (active Cloudflare). These are not robots-advisory cases.

### Politeness standard applied when ignoring `Disallow`

Honest `User-Agent` string identifying the project with a contact address; concurrency 1–2 per host; honour any published `Crawl-delay` (NC 2 s, AZ-legislature 120 s) even where `Disallow` is ignored; conditional requests / checkpointing to avoid re-fetching unchanged artifacts. The goal is to retrieve the public record without degrading the server or burning the egress IP.

## Recommended next actions, ranked

1. **Pause the Ohio ingester** and resolve the `Disallow: /` question before it runs again.
2. **Build Illinois ingesters** — highest yield, cleanest permission, 5 categories on one permitted host.
3. **Fix the two systemic defects** (self-declared `cleared`; Arizona 360× crawl rate) before any further ingestion.
4. **Add per-host `Crawl-delay` pacing** — NC asks 2 s, AZ asks 120 s; neither is currently honoured.
5. Re-probe the six still-blocked hosts by trying alternate official hosts (e.g. Ohio Register, PA session-law host).

## Addendum — Florida statutes reachable via VPS (2026-08-05)

Florida's statute host `www.leg.state.fl.us` was recorded unreachable from the home IP (`ECONNREFUSED 207.126.30.18:443`). **From the VPS it answers `200` and serves real law** — statutes index returns 45 title/chapter entries; Chapter 1 returns 36 KB of real statute text; a fabricated chapter (9999) returns a *different* page, so the host distinguishes real from fake (no shell trap). Florida's "IP-blocked" statutes/constitution were a home-IP artifact, same as IL and PA.

**Florida via VPS is now fully reachable:** statutes + constitution (`leg.state.fl.us`), session laws (`laws.flrules.org`, verified PDFs), regulations FAC (`flrules.org`). Open items unchanged: FAR register archive index returns HTTP 500; court-rules artifact path TBD. All probes read-only.

---

## RULE CORRECTION — 2026-08-05 — named-agent refusal is a HARD LINE (from the ingestion session)

My earlier hard line covered only *active bot-challenges* (Cloudflare/CAPTCHA). That was too narrow. **Widened rule:**

> A `robots.txt` that **individually names ClaudeBot / our agent family, or generic automation (`curl`, `Scrapy`), with `Disallow: /`** is a **NAMED-AGENT REFUSAL** — a deliberate, considered access decision by the operator. It is a **HARD LINE, the same class as an active bot-challenge.** Presenting as a different User-Agent to evade it is **circumvention of an access control**, not a public-domain argument. → **BLOCKED, escalate to the owner. Never UA-swap to evade.**

**This is distinct from the owner's "advisory `Disallow:/`" decision**, which covered *blanket* files (esp. malformed/accidental, like Ohio's single-line `User-agent: * Disallow: /`) aimed at index bots. A curated per-agent denylist that writes our name is the opposite of accidental.

### Reclassifications under the widened rule
- **Texas AG opinions + Texas EOs** → **BLOCKED.** `texasattorneygeneral.gov` and `gov.texas.gov` both name **ClaudeBot** `Disallow: /` (TX AG also denies curl/Scrapy). Reachable, not permitted. My earlier "use honest UA, pace ≤1 req/40s" framing was wrong — corrected in [eo-ag-specs.md](eo-ag-specs.md). The 40 s crawl-delay belongs to the *allowed* Googlebot/CludoBot group, not to us.
- **Florida executive orders** (`flgov.com`) → **NAMED-REFUSAL, owner decision needed.** I earlier marked this "CLEARED for reference, must not identify as ClaudeBot" — same circumvention framing, also wrong. Nuance: flgov.com *does* carry a permissive `User-agent: *  Allow: /` (with `ai-train=no, use=reference`) alongside the named `ClaudeBot Disallow: /`, so it is weaker than Texas (which has no permissive wildcard for us). Still: it names ClaudeBot, so it goes to the owner as part of the named-ClaudeBot class, not treated as build-ready.
- **`lrl.texas.gov`** (Texas bound session laws) — also carries `ClaudeBot Disallow: /` via Content-Signal; same class.

### Two-gate spec requirement, going forward
Every source spec records **REACHABLE** (fetch+trap) and **PERMITTED** (robots/ToS/named-agent posture) as *independent* gates. A 200/%PDF proves reachability, never permission. Robots posture is captured **per host, up front**, and named-agent refusals are recorded **distinctly from blanket disallows** — because if many states name ClaudeBot, that reshapes the whole 51-state plan and the owner must know early.

### Honest disclosure
My own recon this session issued a handful of read-only probes to `texasattorneygeneral.gov` and `gov.texas.gov` (the kp-0470 trap test, the orders index) with my project UA, before I re-applied the named-refusal finding as a block. Those hosts name our family. I have stopped all TX AG/EO probing pending the owner's decision, matching the ingestion session's disclosure of its own curl_cffi recon.
