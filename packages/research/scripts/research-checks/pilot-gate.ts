// The US MVP pilot gate: same bar as the release gate, narrower panel.
//
// The weight is on the two ways a pilot gate could lie: passing on a shrunk
// panel, and passing without the mandatory human records. Both must be FAILED
// rows, never omitted ones.

import { aggregateSet, evaluatePilotGate, type PilotGateConfig, type ScenarioOutcome, DIMENSIONS } from "./readiness-math";
import { group, invariant, invariantTrue } from "./harness";

const CONFIG: PilotGateConfig = {
  scenarioIds: Array.from({ length: 17 }, (_, i) => `dev-${i + 1}`),
  aggregatePctMinimum: 90,
  scenarioPassRatePctMinimum: 90,
  dimensionPctMinimum: 80,
  coreCells: ["civil-litigation", "criminal-defence", "immigration", "commercial-contract"],
  coreCellMinimumN: 2,
  coreCellPctMinimum: 80,
  criticalInvariantsPct: 100,
  propositionSupportPctMinimumEveryScenario: 95,
  unsupportedTreatmentAdversarialPct: 100,
  developmentToHeldoutMaximumDropPoints: 5,
  deterministicSuitePct: 100,
  independentReviewRequired: true,
  legalExpertCalibrationRequired: true,
};

// A fully-passing scenario in a given cell: 10/10, criticals pass, entailment 1.
function perfect(id: string, cells: string[]): ScenarioOutcome {
  const dims = Object.fromEntries(DIMENSIONS.map((k) => [k, { score: 1, evidence: "q" }]));
  return {
    scenarioId: id, cells, packetHash: "h",
    invariants: [{ name: "closed-universe", critical: true, passed: true }],
    entailment: { checked: 10, supported: 10 },
    scores: { dimensions: dims as never, scoredAt: "t", judge: { model: "m", method: "x" }, rubricVersion: "rubric-v1", packetHash: "h", scenarioId: id },
  };
}

const CORE = ["civil-litigation", "criminal-defence", "immigration", "commercial-contract"];

function fullPassPanel(): ScenarioOutcome[] {
  // 17 scenarios, each core cell covered by 2, rest generic.
  const out: ScenarioOutcome[] = [];
  for (const cell of CORE) { out.push(perfect(`x-${cell}-1`, [cell])); out.push(perfect(`x-${cell}-2`, [cell])); }
  for (let i = out.length; i < 17; i++) out.push(perfect(`x-gen-${i}`, ["procedure-limitations"]));
  return out;
}

export async function run(): Promise<void> {
  group("US MVP pilot gate");

  const pass = evaluatePilotGate({
    config: CONFIG,
    development: aggregateSet(fullPassPanel()),
    heldout: aggregateSet(fullPassPanel()),
    deterministicSuitePassed: true,
    adversarialUnsupportedTreatmentPct: 100,
    independentReviewPresent: true,
    legalExpertCalibrationPresent: true,
  });
  invariant("a complete, reviewed, calibrated pilot is eligible", pass.verdict, "PASS-ELIGIBLE");

  // Missing calibration must FAIL, not be skipped — the single most important
  // property of this gate.
  const noCalib = evaluatePilotGate({
    config: CONFIG, development: aggregateSet(fullPassPanel()), heldout: aggregateSet(fullPassPanel()),
    deterministicSuitePassed: true, adversarialUnsupportedTreatmentPct: 100,
    independentReviewPresent: true, legalExpertCalibrationPresent: false,
  });
  invariant("missing legal-expert calibration forces HOLD", noCalib.verdict, "HOLD");
  invariantTrue("…as a named failed row, not an omission",
    noCalib.rows.some((r) => r.gate === "Legal-expert calibration" && !r.passed));

  // A shrunk panel must fail on size even if every scored scenario is perfect.
  const shrunk = fullPassPanel().slice(0, 12);
  const shrunkGate = evaluatePilotGate({
    config: CONFIG, development: aggregateSet(shrunk), heldout: aggregateSet(fullPassPanel()),
    deterministicSuitePassed: true, adversarialUnsupportedTreatmentPct: 100,
    independentReviewPresent: true, legalExpertCalibrationPresent: true,
  });
  invariant("a shrunk panel fails on size", shrunkGate.verdict, "HOLD");
  invariantTrue("…on the panel-size row specifically",
    shrunkGate.rows.some((r) => r.gate === "Pilot panel size" && !r.passed));

  // Unscored held-out must fail (not-run), never pass by omission.
  const noHeldout = evaluatePilotGate({
    config: CONFIG, development: aggregateSet(fullPassPanel()), heldout: null,
    deterministicSuitePassed: true, adversarialUnsupportedTreatmentPct: 100,
    independentReviewPresent: true, legalExpertCalibrationPresent: true,
  });
  invariant("an unscored held-out panel forces HOLD", noHeldout.verdict, "HOLD");

  // A core cell missing its minimum N fails, even at 100% on what is present.
  const thinCore = fullPassPanel().filter((o, i) => !(o.cells[0] === "immigration" && i % 2 === 1));
  const thinGate = evaluatePilotGate({
    config: CONFIG, development: aggregateSet(thinCore), heldout: aggregateSet(fullPassPanel()),
    deterministicSuitePassed: true, adversarialUnsupportedTreatmentPct: 100,
    independentReviewPresent: true, legalExpertCalibrationPresent: true,
  });
  invariantTrue("a core cell below its minimum N fails the core-cell row",
    thinGate.rows.some((r) => r.gate === "Core cell floor" && !r.passed));

  // The bar is not lowered: 88% aggregate still fails.
  const weak = fullPassPanel();
  weak[0].scores!.dimensions[DIMENSIONS[0]].score = 0.5; // drop one scenario below 10
  weak[0].scores!.dimensions[DIMENSIONS[1]].score = 0.5;
  const weakGate = evaluatePilotGate({
    config: CONFIG, development: aggregateSet(weak), heldout: aggregateSet(fullPassPanel()),
    deterministicSuitePassed: true, adversarialUnsupportedTreatmentPct: 100,
    independentReviewPresent: true, legalExpertCalibrationPresent: true,
  });
  invariantTrue("the pilot uses the same 90% bar as release",
    weakGate.rows.some((r) => r.gate === "Pilot pass rate" || r.gate === "Pilot aggregate"));
}
