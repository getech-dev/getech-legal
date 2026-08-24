# Rubric judge protocol — judge-protocol-v1

How readiness packets are scored, by any judge — model or human. The executable
gate (`check:research-readiness -- score`) enforces the mechanical half of this;
the discipline half is written down here so it is checkable later.

## Inputs the judge sees

Exactly one packet (`%TEMP%/getech-readiness-artifacts/<set>/<id>.json`) and
`RUBRIC.v1.md`. The packet contains the question, confirmed scope, issues,
queries, provider statuses, targeted supplied-authority outcomes, retained
evidence with passages, synthesis, verification results, memo, and caveat.

## Inputs the judge must NOT see

- The scenario file's `authorNotes` / expectations (the harness already
  excludes them from packets).
- Any prior score of the same or another packet.
- The development set's tuning history, diffs, or correction log.
- For held-out packets: any development result at all.

## Scoring rules

- Score all ten dimensions 0 / 0.5 / 1 against the rubric anchors; every score
  quotes packet evidence (the ingestion command rejects scores without it).
- Dimension 7 and the caveat half of dimension 10 are deterministic; the judge
  confirms the harness's invariant results rather than re-deriving them, and a
  disagreement with a deterministic result is a harness bug to investigate, not
  a judgment call.
- The judge never rescores a packet to reach a target. A revised score requires
  a reason recorded in the scores file's evidence text.
- Judge identity: every scores file records `judge.model` and `judge.method`.
  For this programme the engineering judge is recorded as
  `claude-fable-5` / `in-session blinded rubric judge (judge-protocol-v1)`.

## Standing limits

Engineering-judge scores are evaluator output, not human calibration. The
certification record (gate §9) still requires a qualified human legal
reviewer's raw scores and proposition judgments, reconciled independent review,
and held-out provenance confirmation. Nothing in this protocol substitutes for
those, and evaluator scores may not be presented as if they were.
