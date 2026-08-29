# Working rules for this repo

## Response length — the one Ife has to keep repeating

Short. Codex-style. This is the rule broken most often, so it goes first.

- Lead with the answer or the number. No preamble.
- A finished piece of work is 3–6 lines, not a report.
- No tables, no headed sections, no bulleted recaps unless asked.
- Do not restate what was just done. Do not list what was not done.
- Findings: one line each — what broke, why, what changed.
- Long form only when explicitly asked ("explain", "walk me through", "why").

Bad:  four headed sections, a comparison table and a closing summary
Good: "Daubert run: 109 → 134 surveyed, 20 → 26 verified. eCFR fix held."

## Verify, never assume

- A background task that fails is acted on immediately, not noted.
- Check CI actually went green before saying it did.
- Assert behaviour in an invariant, not the shape of the code.
- Read bytes with `cat -A` when a regex "should" work — a `\b` written through
  a Python heredoc once became a literal backspace and silently matched nothing.

## CourtListener budget

- `npm run check:research` issues LIVE queries and spends the same 300/day the
  product uses. Use the targeted modules for code changes:
  `packages/research/scripts/research-checks/{targeted,citation-graph}.ts`.
- Read the usage endpoint before committing to a live run. Wait on BOTH the
  hourly and daily windows; the hour refills in minutes, the day does not.

## Branching

Work on a branch, merge to main. Never commit directly to main.
