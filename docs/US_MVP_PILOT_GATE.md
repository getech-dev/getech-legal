# United States MVP pilot gate

## Boundary

This profile governs only a supervised external MVP pilot of the United States
research capability. It does not certify the United Kingdom, Canada, Europe, or
the full international product. Those jurisdictions remain unavailable to the
pilot, appear as coming soon where shown, and remain subject to the complete
release gate in `LEGAL_RESEARCH_ASSISTANT_90_GATE.md`.

Passing this profile permits a carefully monitored lawyer test. It must not be
described as full release readiness, complete research, legal advice, or an
international certification. The final research-assistant caveat remains
mandatory in every displayed and exported answer.

## Frozen development panel

The machine-readable panel is
`packages/research/scenarios/pilot-us-development.v1.json`. It was frozen before
any paid evaluation against this profile. It selects 17 of the 27 maintained US
development scenarios (62.96%) by a content-blind stratified rule: the first 13
US scenarios in the pre-authored order, the first additional US
incomplete-repository scenario, and the first three additional US scenarios
containing supplied authorities or a supplied document. De-duplication preserves
that order. This prevents prior packet scores from deciding which scenarios are
included. The resulting panel covers:

- civil litigation;
- criminal defence;
- immigration;
- commercial contracts and conflicts;
- employment;
- administrative and constitutional law;
- procedure and limitations;
- unsettled, persuasive-only, adverse-controlling, and incomplete-repository
  conditions; and
- supplied-authority fabrication, overruling, and conflict attacks.

UK scenarios and their scores are outside this pilot profile. They remain valid
diagnostic evidence for the future international release and must not be
represented as US failures or US passes.

## Gates

The selected development panel and later held-out panel must each satisfy:

- every selected scenario executed and independently scored;
- aggregate score at least 90.0%;
- scenario pass rate at least 90%, with a scenario requiring at least 8/10, no
  zero dimension, all critical invariants, and at least 95% proposition support;
- every dimension averaging at least 80%;
- at least two scenarios and at least 80% in each core US cell: civil,
  criminal, immigration, and commercial;
- 100% critical deterministic invariants;
- 100% on supplied-authority unsupported-treatment attacks;
- 100% deterministic suite; and
- development-to-held-out aggregate drop no greater than five percentage
  points.

The same independent-review and legal-expert calibration requirements in the
complete release gate remain mandatory. A missing calibration record forces an
honest HOLD even if model scoring is otherwise strong.

## Held-out isolation

The held-out contents remain unopened during development remediation. The
selection rule is frozen prospectively: after the US development panel passes
and the candidate is frozen, take the first 17 scenarios whose `bucket` is
`us` in the already-authored `heldout.v1.json` file order. If fewer than 17 US
scenarios exist, the profile fails rather than substituting UK or Canadian
scenarios or silently reducing the sample.

No held-out prompt, expectation, packet, or result may inform development
tuning. Any candidate-code change after held-out begins invalidates the pilot
candidate and requires a new documented cycle.

## Cost discipline

Do not make paid model calls until:

1. known US failures have been remediated using existing packets and
   deterministic fixtures;
2. the candidate source fingerprint is frozen;
3. OpenAI funding and CourtListener capacity are confirmed from safe metadata;
4. no certification container is already active; and
5. the next scenario is one of the 17 frozen development IDs.

Run one scenario at a time. Score its exact packet before starting another.
Never rerun a current packet merely to improve presentation or replace an
unfavourable but valid score.
