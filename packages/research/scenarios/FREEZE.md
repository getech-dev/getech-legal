# Scenario set freeze record

A scored run is valid only against the exact bytes hashed here. Editing a set
file creates a NEW setVersion and a new freeze entry; it never reuses this one.
The held-out set must not be opened while tuning prompts, aliases, fixtures,
retrieval, or scoring. Any correction motivated by a held-out result produces a
new candidate and a new full run.

## Frozen 2026-08-10

| Set | Version | Scenarios | SHA-256 |
|---|---|---|---|
| development.v1.json | dev-v1.0.0 | 35 | `74ad0267d0ffe30247df9262755751662568e4ba7e1ac8f900d85faac326bdb3` |
| heldout.v1.json | heldout-v1.0.0 | 30 | `798c71c01d5ca22791cf853174e0ed13663b175d0fc78d5488c1c95f86db8962` |

- Rubric: rubric-v1 (`RUBRIC.v1.md`).
- Authorship: both sets authored 2026-08-10 by the engineering agent (Claude,
  this repository's validation session), the held-out set authored after the
  development set and harness were complete, from fresh fact patterns. The
  certification requirement of independently confirmed separate authorship is
  NOT satisfied by this file and remains an outstanding human item — this
  record documents sequence and freezing only.
- Structural validation: both sets pass `validateScenarioSet` (every required
  cell ≥2, ≤2 cells per scenario, ≥30 scenarios, buckets limited to us/uk).
- No funded evaluation run had occurred at freeze time.
