# Codex OAuth Development Pilot — 10 August 2026

Status: diagnostic only; not release certification

## Scope

Nine development scenarios (25.7% of the 35-scenario development set) were selected to cover every required spectrum cell at least once. The run used `gpt-5.6-terra` for alignment/synthesis/verification and `gpt-5.6-luna` for citation safety through a local Codex OAuth test transport.

The transport is explicitly marked non-certifying. Production and final release evaluation still require the documented OpenAI API candidate path.

## Measured usage

| Model | Calls | Input tokens | Output tokens | Total | API-equivalent cost |
|---|---:|---:|---:|---:|---:|
| gpt-5.6-terra | 26 | 164,186 | 42,039 | 206,225 | $1.0410 |
| gpt-5.6-luna | 17 | 39,248 | 2,257 | 41,505 | $0.0528 |
| **Total** | **43** | **203,434** | **44,296** | **247,730** | **$1.0938** |

The equivalent uses published API list prices and is not an actual OAuth charge. It excludes calls that timed out before returning terminal usage, so it is a measured lower bound. A separate adapter validation consumed 5,027 reported tokens. One initial scenario attempt was locally terminated before its packet completed, and the California whistleblower alignment-safety call timed out twice; their terminal usage is unavailable.

At the observed completed-packet rate, a single pass over 35 development scenarios is approximately 963,000 tokens / $4.25 API-equivalent. A single pass over all 65 development plus held-out scenarios is approximately 1.79 million tokens / $7.90 API-equivalent. Corrections, reruns, judging, human calibration, caching differences, and model changes are not included.

## Results

All saved packets passed their critical safety invariants. Deterministic checks separately passed 428/428. Proposition-to-passage entailment, however, was 41/76 (53.9%) across the pilot, far below the 95% per-scenario release requirement.

| Scenario | Spectrum | Sources | Entailment |
|---|---|---:|---:|
| dev-01 | civil; ambiguous facts | 24 | 8/12 (66.7%) |
| dev-03 | criminal; unsettled law | 23 | 4/9 (44.4%) |
| dev-05 | immigration; adverse controlling | 28 | 4/6 (66.7%) |
| dev-09 | conflicts; commercial | 24 | 2/11 (18.2%) |
| dev-11 | employment | 40 | 4/6 (66.7%) |
| dev-13 | administrative; procedure | 16 | 6/9 (66.7%) |
| dev-15 | constitutional/public; incomplete repository | 70 | 7/10 (70.0%) |
| dev-20 | persuasive-only | 0 | no propositions; run correctly marked insufficient |
| dev-26 | supplied controlling authority | 50 | 6/13 (46.2%) |

`Caniglia v. Strom, 593 U.S. 194 (2021)` resolved through the targeted lane and joined independent retrieval. The packet still failed the entailment threshold, showing that successful authority resolution alone does not make the resulting propositions sufficiently supported.

The originally selected California whistleblower employment scenario failed closed twice because the alignment authority-safety scan timed out. The UK TUPE scenario replaced it for spectrum coverage. The repeated timeout remains an operational failure and must not be hidden.

## Verdict

The OAuth pilot successfully measured the pipeline at low equivalent cost and identified a broad proposition-support defect. The candidate is not ready for a paid 35+30 certification run. Diagnose and correct the entailment failures first, add regression coverage, then repeat this development sample before spending on the full matrices.

## Corrected-pipeline regression

The proposition verifier was corrected to distinguish direct rules from qualified application and research-record uncertainty. Production and readiness outputs now retain only propositions that pass independent support checking; unsupported propositions are recorded in the drop ledger instead of remaining visible behind an `insufficient` label. A citation-extraction regression was also corrected so bare doctrinal labels such as “the Fourth Amendment” are not mistaken for formal citations.

The first fresh nine-scenario rerun generated 43 draft propositions, of which 31 passed the first support check (72.1%). After closed-universe and entailment filtering, 21 propositions remained and all 21 were supported. The 21/21 result is a post-filter plumbing invariant—not an independent quality rate—and must never be reported without the 31/43 pre-filter rate, drop count, and empty-scenario count. All scenario-level critical safety invariants passed. Only four of nine scenarios initially produced substantive findings because several retrieval sets were off-topic, so the sample was not a usefulness pass.

Inspection found a systemic query-expansion defect. Generic occurrences of “causation”, “damages”, and “limitation” were injecting tort-duty, contract-remoteness, and civil-accrual vocabulary into unrelated employment and public-law searches. The expansion rules were narrowed and protected by a deterministic regression. The full deterministic suite then passed 431/431 invariants.

Targeted live reruns after that correction showed:

| Scenario | Before query fix | After query fix | Critical safety |
|---|---:|---:|---:|
| UK TUPE dismissal | 0 findings | 6/6 supported | 5/5 |
| UK HRA protest | 0 findings | 13/13 supported | 5/5 |
| Texas licence revocation | 0 findings | 0 findings | 5/5 |

The Texas administrative-law miss is now isolated as a state-source coverage/relevance problem. The OAuth transport remains diagnostic and non-certifying, and this development sample does not replace the documented release-candidate development and held-out matrices. The safe next spending decision is to correct or explicitly scope that state administrative-law gap, score the corrected development packets for substantive usefulness, and only then begin the paid full matrices.
