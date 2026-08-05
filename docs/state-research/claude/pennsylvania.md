# Pennsylvania — State Primary Law Source Research

> ## ⚠️ SCOPE REVISED 2026-08-05 — read before using this file
>
> The project owner narrowed scope to **statutory law, regulations and statewide court rules**. Case law is served by CourtListener and is no longer part of this ingestion effort.
>
> **IN SCOPE (6):** constitution · codified statutes · session laws · administrative code · administrative register · statewide court rules
>
> **OUT OF SCOPE (3):** appellate opinions (case law) · Attorney General opinions · executive orders
>
> Out-of-scope sections below are **retained as reference research and must NOT be ingested.** They are left in place because they cost nothing to keep and record permission findings that would otherwise have to be re-derived. Verdicts and tallies in this file that predate the revision counted all nine categories — the authoritative post-revision tallies are in [source-matrix.md](source-matrix.md) and [HANDOFF.md](HANDOFF.md).
>
> **No artifacts were downloaded for any category, in scope or out.** There is nothing stored to delete.


**Research date:** 2026-08-05
**Researcher:** Claude (branch `claude/state-source-research-fl-il-pa`)
**Overall status:** **PARTIAL** — 2 categories WITHHELD on explicit publisher prohibition, 7 unresolved. **This is the weakest result of the five states and I am not going to dress it up.**

Evidence tags **[S]** / **[T]** / **[I]** as defined in [california.md](california.md).

---

## Honest summary before detail

Of the five states I was assigned, Pennsylvania is where I got least. One finding is decisive and genuinely useful — the official Pennsylvania Code and Bulletin site prohibits all automated agents outright. Everything else is blocked at the network layer from this environment.

I could have filled these sections from general knowledge of Pennsylvania legal publishing. I have not. Categories with no fetched evidence are recorded as empty.

---

## Categories 4 & 5 — Administrative code and register 🚫 **WITHHOLD**

**The Pennsylvania Code (regulations) and the Pennsylvania Bulletin (register) are published together at `www.pacodeandbulletin.gov`, and that site prohibits every unlisted agent.**

Verbatim robots.txt, retrieved 2026-08-05 **[T]**:

```
User-agent: Googlebot
Disallow: /Display/pabull
Disallow: /Display/pacode
Allow: /

User-agent: AdsBot-Google
Disallow:

User-agent: Googlebot-Image
Disallow:

User-agent: Amazonbot
Disallow: /

User-agent: SemrushBot
Disallow: /

User-agent: GPTBot
Disallow: /

User-agent: ChatGPT-User
Disallow: /Display/

User-agent: FacebookExternalHit
Disallow: /

User-agent: facebookexternalhit/1.1
Disallow: /

User-agent: meta-externalagent
Disallow: /

User-agent: node-spider
Disallow: /

User-agent: HeadlessChrome
Disallow: /

User-agent: *
Disallow: /
```

Three things make this the strongest prohibition found in the study:

1. **The wildcard group is `Disallow: /`.** Every agent not named above is barred from the entire site.
2. **Even `Googlebot` is barred from the law itself** — `/Display/pabull` and `/Display/pacode` are precisely the paths that serve the Bulletin and the Code. Google may index the site's chrome, not its content.
3. **`node-spider` and `HeadlessChrome` are named and blocked.** The operator is not merely listing famous crawlers; they are specifically targeting *automation tooling and headless browsers*. **[I]** That forecloses the "use a real browser instead" workaround as a matter of stated intent, not just technique.

**Permission status: WITHHOLD** for both categories. This is a publisher decision recorded in the canonical machine-readable location. No further browsing will change it; only written permission from the Legislative Reference Bureau would.

**[I]** Note the strategic weight: for Pennsylvania this single host carries *both* the administrative code and the administrative register. One robots file closes two of the nine categories at once.

---

## Categories 1, 2 — Constitution and codified statutes 🚫 unreachable

| Field | Value |
|---|---|
| Expected publisher | Pennsylvania General Assembly / Legislative Reference Bureau |
| Expected landing page | `https://www.palegis.us/statutes` — **could not be loaded** |
| Permission status | **NEEDS-CONFIRMATION** |

**Tested [T]:** `curl https://www.palegis.us/robots.txt` → code `000`; `WebFetch https://www.palegis.us/statutes` → `ECONNREFUSED 216.157.112.153:443`. Both egress paths refused.

**Nothing recorded** — no current-through date, no formats, no bulk availability, no distinction between consolidated and unconsolidated statutes.

---

## Category 3 — Session laws 🚫 unreachable

| Field | Value |
|---|---|
| Expected publisher | Legislative Reference Bureau |
| Expected host | `palrb.us` — **could not be loaded** |
| Permission status | **NEEDS-CONFIRMATION** |

**Tested [T]:** `curl https://palrb.us/robots.txt` → code `000`.

**Nothing recorded** — no coverage years, no numbering scheme, no formats.

---

## Categories 6 & 9 — Court rules and appellate opinions 🚫 unreachable

| Field | Value |
|---|---|
| Expected publisher | Supreme Court of Pennsylvania / Administrative Office of Pennsylvania Courts |
| Expected host | `www.pacourts.us` — **could not be loaded** |
| Permission status | **NEEDS-CONFIRMATION** |

**Tested [T]:** `curl https://www.pacourts.us/robots.txt` → **Access Denied** page, reference `#18.b6c01302.1785942978.6bc7e4`.

**[I]** Same WAF product and denial format as Illinois's `ilsos.gov` — a shared vendor blocking this environment's address range, not two independent policy decisions. Worth noting because it means one network change could unblock several states at once.

**Nothing recorded** for either category. Pennsylvania's appellate structure (Superior Court and Commonwealth Court alongside the Supreme Court) is **not** confirmed from source and is deliberately not asserted here.

---

## Category 7 — Governor's executive orders ⚠️ partially probed

| Field | Value |
|---|---|
| Expected publisher | Office of Administration / Office of the Governor |
| Probed host | `www.oa.pa.gov` — HTTP **301**, following redirects landed on a **PA.gov search page**, not a robots.txt **[T]** |
| Robots.txt | **None served** at that host **[T]** |
| Permission status | **NEEDS-CONFIRMATION** |

**[I]** No robots.txt means no robots-based prohibition, but the redirect to a generic search page means I never located the executive-orders index. Numbering, coverage and formats are **unrecorded**.

---

## Category 8 — Attorney General opinions 🚫 actively blocked

| Field | Value |
|---|---|
| Expected publisher | Office of Attorney General of Pennsylvania |
| Host | `www.attorneygeneral.gov` |
| Permission status | **NEEDS-CONFIRMATION** |

**Tested [T]:** `curl -L https://www.attorneygeneral.gov/robots.txt` → redirected to **`https://www.attorneygeneral.gov/blocked/`**, HTTP **403**.

**[I]** Note what happened: the site did not 404 or time out — it *redirected the request to a page named `/blocked/`*. That is an intentional block-and-explain response to an unrecognised client, which is a stronger signal than a bare 403. Whether it keys on IP range or User-Agent is unknown.

**Nothing recorded** about Pennsylvania AG opinions.

---

## Blockers

| # | Categories | Status | Blocker |
|---|---|---|---|
| 1 | Administrative code, administrative register | **WITHHOLD** | `pacodeandbulletin.gov` robots ends `User-agent: * / Disallow: /`, bars Googlebot from `/Display/pacode` and `/Display/pabull`, and names `HeadlessChrome` and `node-spider` **[T]**. Requires written LRB permission. |
| 2 | Constitution, statutes | **NEEDS-CONFIRMATION** | `palegis.us` refuses TCP/443 both paths **[T]**. |
| 3 | Session laws | **NEEDS-CONFIRMATION** | `palrb.us` refuses TCP/443 **[T]**. |
| 4 | Court rules, appellate opinions | **NEEDS-CONFIRMATION** | `pacourts.us` WAF Access Denied, ref `#18.b6c01302.1785942978.6bc7e4` **[T]**. |
| 5 | Executive orders | **NEEDS-CONFIRMATION** | Index not located; `oa.pa.gov` redirects to a search page **[T]**. |
| 6 | Attorney General opinions | **NEEDS-CONFIRMATION** | Redirected to `/blocked/`, HTTP 403 **[T]**. |

---

## Verdict

**PARTIAL — and the thinnest of the five.**

One category pair is definitively closed by publisher instruction, which is a real and reusable finding: **Pennsylvania's regulations and register cannot be ingested from the official site without written permission**, and that is worth knowing before anyone budgets engineering time for it. Everything else is unresolved because five separate Pennsylvania hosts refused this environment.

**[I]** The pattern — `pacourts.us` and `ilsos.gov` returning identically-formatted WAF denials, `palegis.us`/`palrb.us`/`ilga.gov`/`leg.state.fl.us` all refusing TCP/443 — points to a single environmental cause rather than six independent state decisions. That is a hypothesis I could not test from inside the affected environment.

Pennsylvania is **not** READY-FOR-IMPLEMENTATION, and it is the state I would re-run first from a clean network.

**Best first ingestion source:** **none identified.** Every reachable Pennsylvania source is either prohibited or was never located. I am not going to nominate a "best" source where I have no evidence for any.

**Recommended rate limits [I]:** not applicable — nothing is currently cleared to fetch. `pacodeandbulletin.gov`: **do not fetch**.
