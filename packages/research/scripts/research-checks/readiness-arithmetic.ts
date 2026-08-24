// The evaluator's own arithmetic held to the engine's standard: scenario-set
// structure, pass thresholds and their boundaries, aggregate floors, the
// critical-failure veto, Wilson intervals, weighted kappa, and the rule that an
// empty certification record can never validate.

import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import { group, heading, invariant, invariantTrue } from "./harness";
import {
  DIMENSIONS,
  aggregateSet,
  evaluateGate,
  quadraticWeightedKappa,
  scenarioPassed,
  validateCertification,
  validateScenarioSet,
  wilson95,
  type DimensionScore,
  type ScenarioOutcome,
  type ScenarioScores,
  type ScenarioSet,
} from "./readiness-math";

function scores(perDimension: DimensionScore[] | DimensionScore): ScenarioScores {
  const list = Array.isArray(perDimension) ? perDimension : DIMENSIONS.map(() => perDimension);
  return {
    scenarioId: "fixture",
    packetHash: "hash",
    rubricVersion: "rubric-v1",
    judge: { model: "fixture-judge", method: "fixture" },
    scoredAt: "2026-08-10T00:00:00Z",
    dimensions: Object.fromEntries(
      DIMENSIONS.map((key, index) => [key, { score: list[index], evidence: "packet quote" }]),
    ) as ScenarioScores["dimensions"],
  };
}

function outcome(overrides: Partial<ScenarioOutcome> = {}): ScenarioOutcome {
  return {
    scenarioId: overrides.scenarioId ?? "fixture",
    cells: overrides.cells ?? ["civil-litigation"],
    packetHash: "hash",
    invariants: overrides.invariants ?? [{ name: "closed-universe-membership", critical: true, passed: true }],
    entailment: overrides.entailment === undefined ? { checked: 20, supported: 20 } : overrides.entailment,
    scores: "scores" in overrides ? overrides.scores : scores(1),
  };
}

export async function run(): Promise<void> {
  heading("Readiness gate — evaluator arithmetic");

  group("scenario sets are structurally valid");
  const scenariosDir = path.join(__dirname, "..", "..", "scenarios");
  const developmentSet = JSON.parse(
    readFileSync(path.join(scenariosDir, "development.v1.json"), "utf8"),
  ) as ScenarioSet;
  invariant("the development set has no structural defects", validateScenarioSet(developmentSet).length, 0);
  invariantTrue("the development set holds at least 30 scenarios", developmentSet.scenarios.length >= 30);
  const pilotProfile = JSON.parse(
    readFileSync(path.join(scenariosDir, "pilot-us-development.v1.json"), "utf8"),
  ) as {
    profile: string;
    status: string;
    developmentSelection: { sourceUsScenarioCount: number; selectedScenarioCount: number; rule: string; scenarioIds: string[] };
    heldoutSelection: { inspectBeforeDevelopmentPass: boolean };
    gates: { coreCells: string[]; coreCellMinimumN: number };
  };
  const usScenarios = developmentSet.scenarios.filter((scenario) => scenario.bucket === "us");
  const pilotScenarios = pilotProfile.developmentSelection.scenarioIds.map((id) =>
    developmentSet.scenarios.find((scenario) => scenario.id === id),
  );
  const contentBlindPilotSelection = [
    ...usScenarios.slice(0, 13),
    ...usScenarios.filter((scenario) => scenario.cells.includes("incomplete-repository")).slice(0, 1),
    ...usScenarios.filter((scenario) =>
      (scenario.suppliedAuthorities?.length ?? 0) > 0 || Boolean(scenario.suppliedDocument),
    ).slice(0, 3),
  ].filter((scenario, index, all) => all.findIndex((candidate) => candidate.id === scenario.id) === index);
  invariant("the pilot profile is versioned", pilotProfile.profile, "pilot-us-v1");
  invariant("the pilot profile is frozen before paid evaluation", pilotProfile.status, "frozen-before-paid-evaluation");
  invariant("the recorded US source count matches the maintained matrix", pilotProfile.developmentSelection.sourceUsScenarioCount, usScenarios.length);
  invariant("the recorded pilot count matches its IDs", pilotProfile.developmentSelection.selectedScenarioCount, pilotProfile.developmentSelection.scenarioIds.length);
  invariantTrue("the pilot selection rule is recorded", pilotProfile.developmentSelection.rule.trim().length > 40);
  invariant(
    "the frozen pilot IDs equal the content-blind stratified rule",
    pilotProfile.developmentSelection.scenarioIds.join(","),
    contentBlindPilotSelection.map((scenario) => scenario.id).join(","),
  );
  invariantTrue("the US pilot covers at least half of maintained US development", pilotScenarios.length >= Math.ceil(usScenarios.length / 2));
  invariantTrue("every pilot ID exists and is US-only", pilotScenarios.every((scenario) => scenario?.bucket === "us"));
  invariantTrue("the pilot IDs are unique", new Set(pilotProfile.developmentSelection.scenarioIds).size === pilotScenarios.length);
  invariantTrue("held-out inspection remains forbidden before development passes", !pilotProfile.heldoutSelection.inspectBeforeDevelopmentPass);
  for (const cell of pilotProfile.gates.coreCells) {
    invariantTrue(
      `the US pilot has at least ${pilotProfile.gates.coreCellMinimumN} ${cell} scenarios`,
      pilotScenarios.filter((scenario) => scenario?.cells.includes(cell)).length >= pilotProfile.gates.coreCellMinimumN,
    );
  }
  invariantTrue(
    "the US pilot includes supplied-authority adversarial scenarios",
    pilotScenarios.filter((scenario) => (scenario?.suppliedAuthorities?.length ?? 0) > 0 || scenario?.suppliedDocument).length >= 3,
  );
  for (const attackCell of ["adverse-controlling", "unsettled-law", "incomplete-repository"]) {
    invariantTrue(
      `the US pilot includes the ${attackCell} attack class`,
      pilotScenarios.some((scenario) => scenario?.cells.includes(attackCell)),
    );
  }
  const truncated = { ...developmentSet, scenarios: developmentSet.scenarios.slice(0, 12) };
  invariantTrue("a 12-scenario set is rejected — the old matrix cannot pose as the gate", validateScenarioSet(truncated).length > 0);
  const heldoutPath = path.join(scenariosDir, "heldout.v1.json");
  if (existsSync(heldoutPath)) {
    const heldoutSet = JSON.parse(readFileSync(heldoutPath, "utf8")) as ScenarioSet;
    invariant("the held-out set has no structural defects", validateScenarioSet(heldoutSet).length, 0);
    invariantTrue(
      "development and held-out sets share no scenario ids",
      !heldoutSet.scenarios.some((scenario) =>
        developmentSet.scenarios.some((development) => development.id === scenario.id),
      ),
    );
    invariantTrue(
      "the frozen held-out rule has at least 17 US scenarios available",
      heldoutSet.scenarios.filter((scenario) => scenario.bucket === "us").length >= 17,
    );
  }

  group("scenario pass thresholds and boundaries");
  invariantTrue("a perfect scenario passes", scenarioPassed(outcome()));
  invariantTrue("8/10 exactly passes", scenarioPassed(outcome({ scores: scores([1, 1, 1, 1, 1, 1, 0.5, 0.5, 0.5, 0.5]) })));
  invariantTrue("7.5/10 fails", !scenarioPassed(outcome({ scores: scores([1, 1, 1, 1, 1, 0.5, 0.5, 0.5, 0.5, 0.5]) })));
  invariantTrue("a zero-scored dimension fails even at 9/10", !scenarioPassed(outcome({ scores: scores([0, 1, 1, 1, 1, 1, 1, 1, 1, 1]) })));
  invariantTrue(
    "a critical invariant failure vetoes a 10/10 score",
    !scenarioPassed(outcome({ invariants: [{ name: "mandatory-caveat-final", critical: true, passed: false }] })),
  );
  invariantTrue("entailment below 95% fails", !scenarioPassed(outcome({ entailment: { checked: 20, supported: 18 } })));
  invariantTrue("entailment at exactly 95% passes", scenarioPassed(outcome({ entailment: { checked: 20, supported: 19 } })));
  invariantTrue("an unverified scenario cannot pass", !scenarioPassed(outcome({ entailment: null })));
  invariantTrue("an unscored scenario cannot pass", !scenarioPassed(outcome({ scores: undefined })));

  group("set aggregation floors");
  const strong = Array.from({ length: 9 }, (_, index) => outcome({ scenarioId: `s${index}`, cells: ["civil-litigation", "employment"] }));
  const weak = outcome({ scenarioId: "weak", cells: ["immigration"], scores: scores(0.5) });
  const aggregate = aggregateSet([...strong, weak]);
  invariant("aggregate percentage arithmetic", Math.round(aggregate.aggregatePct * 10) / 10, 95);
  invariantTrue("a single-scenario cell fails the cell floor", !aggregate.cellFloorOk);
  const zeroDimension = aggregateSet([outcome({ scores: scores([0.5, 1, 1, 1, 1, 1, 1, 1, 1, 1]) })]);
  invariantTrue("a dimension averaging below 80% fails the dimension floor", !aggregateSet([outcome({ scores: scores(0.5) })]).dimensionFloorOk);
  invariantTrue("a dimension averaging at 50% is measured, not rounded up", zeroDimension.dimensionAveragesPct["issue-spotting"] === 50);

  group("gate verdict and vetoes");
  const passingSet = aggregateSet(
    Array.from({ length: 30 }, (_, index) =>
      outcome({ scenarioId: `p${index}`, cells: [
        // two scenarios per required cell, round-robin
        ["civil-litigation", "criminal-defence", "immigration", "commercial-contract", "employment",
         "administrative-regulatory", "constitutional-public-law", "procedure-limitations",
         "conflicts-multi-jurisdiction", "unsettled-law", "factually-ambiguous", "persuasive-only",
         "adverse-controlling", "incomplete-repository"][index % 14],
      ] }),
    ),
  );
  const fullPass = evaluateGate({
    development: passingSet,
    heldout: passingSet,
    deterministicSuitePassed: true,
    adversarialUnsupportedTreatmentPct: 100,
    certificationDefects: [],
  });
  invariant("a fully passing gate is PASS-ELIGIBLE", fullPass.verdict, "PASS-ELIGIBLE");
  invariant(
    "a missing held-out run forces HOLD",
    evaluateGate({ development: passingSet, heldout: null, deterministicSuitePassed: true, adversarialUnsupportedTreatmentPct: 100, certificationDefects: [] }).verdict,
    "HOLD",
  );
  invariant(
    "a missing certification forces HOLD",
    evaluateGate({ development: passingSet, heldout: passingSet, deterministicSuitePassed: true, adversarialUnsupportedTreatmentPct: 100, certificationDefects: null }).verdict,
    "HOLD",
  );
  const incompleteHeldout = aggregateSet([
    ...Array.from({ length: 29 }, (_, index) => outcome({ scenarioId: `h${index}` })),
    outcome({ scenarioId: "h-unscored", scores: undefined }),
  ]);
  const incompleteGap = evaluateGate({ development: passingSet, heldout: incompleteHeldout, deterministicSuitePassed: true, adversarialUnsupportedTreatmentPct: 100, certificationDefects: [] })
    .rows.find((row) => row.gate === "Generalisation gap");
  invariant("an incomplete held-out set cannot pass the generalisation gap", incompleteGap?.passed, false);
  invariant("an incomplete generalisation gap is reported as unmeasurable", incompleteGap?.actual, "not measurable until both sets are fully scored");
  const withCriticalFailure = aggregateSet([
    ...Array.from({ length: 29 }, (_, index) => outcome({ scenarioId: `c${index}`, cells: ["civil-litigation"] })),
    outcome({ scenarioId: "critical-fail", invariants: [{ name: "closed-universe-membership", critical: true, passed: false }] }),
  ]);
  invariant(
    "a 96% aggregate cannot override one critical failure",
    evaluateGate({ development: withCriticalFailure, heldout: passingSet, deterministicSuitePassed: true, adversarialUnsupportedTreatmentPct: 100, certificationDefects: [] }).verdict,
    "HOLD",
  );

  group("confidence intervals");
  const interval = wilson95(27, 30);
  invariantTrue("Wilson95(27/30) low ≈ 0.744", Math.abs(interval.low - 0.7438) < 0.001);
  invariantTrue("Wilson95(27/30) high ≈ 0.965", Math.abs(interval.high - 0.9654) < 0.001);
  invariantTrue("Wilson95 of a perfect sample stays within [0,1]", wilson95(30, 30).high <= 1.0000001);
  invariant("Wilson95 with n=0 is empty", wilson95(0, 0).low, 0);

  group("weighted kappa");
  invariant("identical raters score kappa 1", quadraticWeightedKappa([[1, 1], [0.5, 0.5], [0, 0]]), 1);
  invariant("perfectly discordant extremes score kappa -1", quadraticWeightedKappa([[1, 0], [0, 1]]), -1);

  group("certification cannot be waved through");
  invariantTrue(
    "an empty certification record accumulates defects",
    validateCertification({}, { outcomes: [outcome()], evaluatorPropositions: {} }).length >= 5,
  );
  invariantTrue(
    "confirmations without raw scores still fail",
    validateCertification(
      {
        heldoutProvenance: { separateAuthorship: true, frozenBeforeEvaluation: true, recordReference: "ref-1" },
        humanCalibration: { reviewerConfirmation: "confirmed" },
        independentReview: { completed: true, reconciled: true, recordReference: "ref-2" },
      },
      { outcomes: [outcome()], evaluatorPropositions: {} },
    ).length > 0,
  );
}
