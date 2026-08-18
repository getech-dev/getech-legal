# State regulation corpus — coverage and scraper status

Recorded 2026-08-18. Verified against the live `open_us_law_sections` table and
the scraper manifest on the certification VPS.

## What is actually loaded

State **statutes** and **constitutions**: complete, every jurisdiction.
State **regulations**: **partial — 12 states, 167,755 sections.** State **court
rules**: 7 states, 7,413 rules.

Regulation states: WA VA OH WI MN MD ID NM SC KY ME CO. The authoritative list
lives in `packages/research/src/state-regulation-coverage.ts`.

A prior code comment claimed "Minnesota only". That was stale by eleven states
and has been corrected. The lesson is recorded in `state-regulation-coverage.ts`:
a coverage claim must be dated and checked, because this one drifted badly.

## The crawl is stalled, not finished

The regulation sweep ran 6–7 August against 14 state scrapers and then stopped.
Twelve states loaded. Two did not, and neither is fixable by rerunning:

- **Kansas** — the scraper loads a multi-hundred-MB KAR PDF whole into memory and
  is OOM-killed (rc=137). Retried 2026-08-18 with `--workers 1`; killed again at
  392s with 6.6 GB free, because the ceiling is one giant PDF, not concurrency.
  Fix: stream/chunk the PDF, do not `--workers` it.
- **Illinois** — the scraper exits 0 but returns "0 sections to fetch" on every
  title. Illinois changed its site structure; the selectors are stale. Fix: the
  scraper, not a rerun.

## Montana (dev-23) has no scraper and no cheap source

There is no Montana regulation scraper. The ARM is not in the 14-state set.

Both obvious free sources block automated access:
- `rules.mt.gov` — anti-bot, flagged in the upstream coverage manifest ("deep
  paths are anti-bot; headers/proxy").
- `regulations.justia.com/states/montana` — HTTP 403 even from the VPS with a
  browser user agent (Cloudflare-style protection).

So Montana ARM requires anti-bot scraping infrastructure. It is a scoped
project, not a scraper that can be pointed and run.

## Recommended path

The 14 existing scrapers each target one state's own portal, which is why the
sweep is fragile (2 of 14 broken on rerun) and half-finished. `regulations.justia.com`
has a **uniform structure across all 50 states**. One Justia-shaped scraper,
built with anti-bot handling, would cover Montana AND backfill the ~35 states
never attempted AND replace the broken IL/KS one-offs — a better investment than
continuing state-by-state.

Until then, `state-regulation-coverage.ts` discloses the gap honestly: a state
administrative matter whose regulations are not loaded is told so specifically,
as a coverage limitation and never as an absence of law.
