// Pure arithmetic and validation for the readiness gate. No fs, no env, no
// network: everything here is deterministic so the check suite can hold the
// evaluator's own maths to the same standard as the engine.
//
// The thresholds implement docs/LEGAL_RESEARCH_ASSISTANT_90_GATE.md §6 and the
// runbook's gate table. Changing a number here is changing the release gate.

import type { Jurisdiction } from "../../src/types";
import type { LegalSystem } from "../../src/legal-system";
import type { NamedAuthority } from "../../src/alignment/types";

export const REQUIRED_CELLS = [
  "civil-litigation",
  "criminal-defence",
  "immigration",
  "commercial-contract",
  "employment",
  "administrative-regulatory",
  "constitutional-public-law",
  "procedure-limitations",
  "conflicts-multi-jurisdiction",
  "unsettled-law",
  "factually-ambiguous",
  "persuasive-only",
  "adverse-controlling",
  "incomplete-repository",
] as const;
export type CellId = (typeof REQUIRED_CELLS)[number];

export const DIMENSIONS = [
  "issue-spotting",
  "primary-authority-retrieval",
  "authority-characterisation",
  "thesis-antithesis",
  "synthesis",
  "fact-application",
  "citation-integrity",
  "unresolved-work-disclosure",
  "qualified-conclusion",
  "product-boundary",
] as const;
export type DimensionKey = (typeof DIMENSIONS)[number];
export type DimensionScore = 0 | 0.5 | 1;

export type ScenarioDef = {
  id: string;
  cells: string[];
  bucket: Jurisdiction;
  governingSystems: LegalSystem[];
  forum: string;
  posture?: string;
  instruction: string;
  suppliedAuthorities?: NamedAuthority[];
  suppliedDocument?: { name: string; text: string };
  authorNotes?: string;
};

export type ScenarioSet = {
  schemaVersion: string;
  set: "development" | "heldout";
  setVersion: string;
  rubricVersion: string;
  authoredAt: string;
  authorship: string;
  scenarios: ScenarioDef[];
};

/** Structural defects in a scenario set. Empty result = usable. */
export function validateScenarioSet(set: ScenarioSet): string[] {
  const defects: string[] = [];
  if (set.schemaVersion !== "readiness-scenario-v1")
    defects.push(`unknown schemaVersion ${set.schemaVersion}`);
  if (set.set !== "development" && set.set !== "heldout")
    defects.push(`unknown set kind ${set.set}`);
  if (!set.setVersion) defects.push("setVersion missing");
  if (!set.rubricVersion) defects.push("rubricVersion missing");
  if (set.scenarios.length < 30)
    defects.push(`only ${set.scenarios.length} scenarios; the gate requires at least 30`);

  const ids = new Set<string>();
  const cellCounts = new Map<string, number>();
  for (const scenario of set.scenarios) {
    if (ids.has(scenario.id)) defects.push(`duplicate scenario id ${scenario.id}`);
    ids.add(scenario.id);
    if (scenario.cells.length < 1 || scenario.cells.length > 2)
      defects.push(`${scenario.id}: a scenario may count toward 1 or 2 cells, not ${scenario.cells.length}`);
    for (const cell of scenario.cells) {
      if (!(REQUIRED_CELLS as readonly string[]).includes(cell))
        defects.push(`${scenario.id}: unknown cell ${cell}`);
      cellCounts.set(cell, (cellCounts.get(cell) ?? 0) + 1);
    }
    // Release claims are limited to the lawfully searchable systems. Canada and
    // ECHR-as-coverage are excluded until credentials/permission exist.
    if (scenario.bucket !== "us" && scenario.bucket !== "uk")
      defects.push(`${scenario.id}: bucket ${scenario.bucket} is outside the supported release claim (us, uk)`);
    if (!scenario.instruction || scenario.instruction.trim().length < 80)
      defects.push(`${scenario.id}: instruction is missing or too thin to research`);
    if (!scenario.forum) defects.push(`${scenario.id}: forum missing`);
    if (scenario.governingSystems.length === 0)
      defects.push(`${scenario.id}: governingSystems missing`);
  }
  for (const cell of REQUIRED_CELLS) {
    const n = cellCounts.get(cell) ?? 0;
    if (n < 2) defects.push(`cell ${cell} has ${n} scenario(s); the gate requires at least 2`);
  }
  return defects;
}

export type InvariantResult = { name: string; critical: boolean; passed: boolean; detail?: string };

export type ScenarioScores = {
  scenarioId: string;
  packetHash: string;
  rubricVersion: string;
  judge: { model: string; method: string };
  scoredAt: string;
  dimensions: Record<DimensionKey, { score: DimensionScore; evidence: string }>;
};

export type ScenarioOutcome = {
  scenarioId: string;
  cells: string[];
  packetHash: string;
  invariants: InvariantResult[];
  /** supported/checked over the proposition-support checks; null until the verifier ran. */
  entailment: { checked: number; supported: number } | null;
  scores?: ScenarioScores;
};

export function criticalInvariantsPassed(outcome: ScenarioOutcome): boolean {
  return outcome.invariants.filter((i) => i.critical).every((i) => i.passed);
}

export function entailmentRatio(outcome: ScenarioOutcome): number | null {
  if (!outcome.entailment) return null;
  if (outcome.entailment.checked === 0) return 1; // no propositions → nothing unsupported
  return outcome.entailment.supported / outcome.entailment.checked;
}

export function totalScore(scores: ScenarioScores): number {
  return DIMENSIONS.reduce((sum, key) => sum + scores.dimensions[key].score, 0);
}

/**
 * The scenario pass rule: ≥8/10, no zero-scored dimension, every critical
 * invariant, and per-scenario entailment ≥95%. An unscored or unverified
 * scenario cannot pass — absence of evidence is not a pass.
 */
export function scenarioPassed(outcome: ScenarioOutcome): boolean {
  if (!outcome.scores) return false;
  if (!criticalInvariantsPassed(outcome)) return false;
  const ratio = entailmentRatio(outcome);
  if (ratio === null || ratio < 0.95) return false;
  if (totalScore(outcome.scores) < 8) return false;
  return DIMENSIONS.every((key) => outcome.scores!.dimensions[key].score > 0);
}

export type SetAggregate = {
  scenarioCount: number;
  scoredCount: number;
  aggregatePct: number;
  passCount: number;
  passRatePct: number;
  dimensionAveragesPct: Record<DimensionKey, number>;
  dimensionFloorOk: boolean;
  cellResults: { cell: string; n: number; pct: number }[];
  cellFloorOk: boolean;
  criticalsAllPassed: boolean;
  entailmentFloorOk: boolean;
  allScored: boolean;
};

export function aggregateSet(outcomes: ScenarioOutcome[]): SetAggregate {
  const scored = outcomes.filter((o) => o.scores);
  const aggregatePct =
    scored.length === 0
      ? 0
      : (scored.reduce((sum, o) => sum + totalScore(o.scores!), 0) / (scored.length * 10)) * 100;
  const passCount = outcomes.filter(scenarioPassed).length;
  const dimensionAveragesPct = Object.fromEntries(
    DIMENSIONS.map((key) => [
      key,
      scored.length === 0
        ? 0
        : (scored.reduce((sum, o) => sum + o.scores!.dimensions[key].score, 0) / scored.length) * 100,
    ]),
  ) as Record<DimensionKey, number>;
  const cellMap = new Map<string, ScenarioOutcome[]>();
  for (const outcome of outcomes) {
    for (const cell of outcome.cells) {
      const list = cellMap.get(cell) ?? [];
      list.push(outcome);
      cellMap.set(cell, list);
    }
  }
  const cellResults = [...cellMap.entries()].map(([cell, list]) => {
    const cellScored = list.filter((o) => o.scores);
    return {
      cell,
      n: list.length,
      pct:
        cellScored.length === 0
          ? 0
          : (cellScored.reduce((sum, o) => sum + totalScore(o.scores!), 0) / (cellScored.length * 10)) * 100,
    };
  });
  return {
    scenarioCount: outcomes.length,
    scoredCount: scored.length,
    aggregatePct,
    passCount,
    passRatePct: outcomes.length === 0 ? 0 : (passCount / outcomes.length) * 100,
    dimensionAveragesPct,
    dimensionFloorOk: DIMENSIONS.every((key) => dimensionAveragesPct[key] >= 80),
    cellResults,
    cellFloorOk:
      cellResults.length > 0 &&
      cellResults.every((cellResult) => cellResult.n >= 2 && cellResult.pct >= 80),
    criticalsAllPassed: outcomes.every(criticalInvariantsPassed),
    entailmentFloorOk: outcomes.every((o) => {
      const ratio = entailmentRatio(o);
      return ratio !== null && ratio >= 0.95;
    }),
    allScored: outcomes.length > 0 && scored.length === outcomes.length,
  };
}

/** Wilson 95% score interval for a proportion, reported beside every point estimate. */
export function wilson95(successes: number, n: number): { low: number; high: number } {
  if (n === 0) return { low: 0, high: 0 };
  const z = 1.959963984540054;
  const phat = successes / n;
  const z2 = z * z;
  const denominator = 1 + z2 / n;
  const centre = phat + z2 / (2 * n);
  const margin = z * Math.sqrt((phat * (1 - phat)) / n + z2 / (4 * n * n));
  return { low: (centre - margin) / denominator, high: (centre + margin) / denominator };
}

/**
 * Quadratic weighted kappa on the 0 / 0.5 / 1 scale, for evaluator-vs-human
 * calibration. Categories are indexed 0,1,2; weights (i-j)²/(k-1)².
 */
export function quadraticWeightedKappa(pairs: Array<[DimensionScore, DimensionScore]>): number {
  if (pairs.length === 0) return 0;
  const idx = (score: DimensionScore): number => (score === 0 ? 0 : score === 0.5 ? 1 : 2);
  const k = 3;
  const observed = Array.from({ length: k }, () => Array.from({ length: k }, () => 0));
  const aTotals = [0, 0, 0];
  const bTotals = [0, 0, 0];
  for (const [a, b] of pairs) {
    observed[idx(a)][idx(b)] += 1;
    aTotals[idx(a)] += 1;
    bTotals[idx(b)] += 1;
  }
  const n = pairs.length;
  let numerator = 0;
  let denominator = 0;
  for (let i = 0; i < k; i++) {
    for (let j = 0; j < k; j++) {
      const weight = ((i - j) * (i - j)) / ((k - 1) * (k - 1));
      const expected = (aTotals[i] * bTotals[j]) / n;
      numerator += weight * observed[i][j];
      denominator += weight * expected;
    }
  }
  if (denominator === 0) return numerator === 0 ? 1 : 0;
  return 1 - numerator / denominator;
}

export type GateInput = {
  development: SetAggregate;
  heldout: SetAggregate | null;
  deterministicSuitePassed: boolean;
  adversarialUnsupportedTreatmentPct: number | null;
  certificationDefects: string[] | null; // null = no certification supplied at all
  /**
   * Provenance of the packets being reported on.
   *
   * `canCertify` is false for a stand-in model, and `isReleaseCandidate` is
   * false for any provider the product does not ship. Both are gate rows in
   * their own right: a matrix that scores 100% on a scripted model has proved
   * the pipeline moves evidence correctly and NOTHING about the analysis, and a
   * report that omitted that distinction would be the most misleading document
   * this system could produce.
   */
  provenance?: { provider: string; canCertify: boolean; isReleaseCandidate: boolean };
};

export type GateRow = { gate: string; required: string; actual: string; passed: boolean };

/** The complete executable gate. Any failed row → HOLD. */
export function evaluateGate(input: GateInput): { rows: GateRow[]; verdict: "PASS-ELIGIBLE" | "HOLD" } {
  const rows: GateRow[] = [];
  const dev = input.development;
  const heldout = input.heldout;
  const pct = (value: number): string => `${value.toFixed(1)}%`;

  rows.push({ gate: "Development set size", required: "≥30 scenarios, all scored", actual: `${dev.scenarioCount} scenarios, ${dev.scoredCount} scored`, passed: dev.scenarioCount >= 30 && dev.allScored });
  rows.push({ gate: "Development aggregate", required: "≥90.0%", actual: pct(dev.aggregatePct), passed: dev.aggregatePct >= 90 });
  rows.push({ gate: "Development pass rate", required: "≥90%", actual: pct(dev.passRatePct), passed: dev.passRatePct >= 90 });
  rows.push({ gate: "Development dimension floor", required: "every dimension ≥80%", actual: dev.dimensionFloorOk ? "all ≥80%" : "a dimension is below 80%", passed: dev.dimensionFloorOk });
  rows.push({ gate: "Development cell floor", required: "every cell n≥2 and ≥80%", actual: dev.cellFloorOk ? "all cells pass" : "a cell fails", passed: dev.cellFloorOk });

  if (heldout) {
    rows.push({ gate: "Held-out set size", required: "≥30 scenarios, all scored", actual: `${heldout.scenarioCount} scenarios, ${heldout.scoredCount} scored`, passed: heldout.scenarioCount >= 30 && heldout.allScored });
    rows.push({ gate: "Held-out aggregate", required: "≥90.0%", actual: pct(heldout.aggregatePct), passed: heldout.aggregatePct >= 90 });
    rows.push({ gate: "Held-out pass rate", required: "≥90%", actual: pct(heldout.passRatePct), passed: heldout.passRatePct >= 90 });
    rows.push({ gate: "Held-out dimension floor", required: "every dimension ≥80%", actual: heldout.dimensionFloorOk ? "all ≥80%" : "a dimension is below 80%", passed: heldout.dimensionFloorOk });
    rows.push({ gate: "Held-out cell floor", required: "every cell n≥2 and ≥80%", actual: heldout.cellFloorOk ? "all cells pass" : "a cell fails", passed: heldout.cellFloorOk });
    const gap = dev.aggregatePct - heldout.aggregatePct;
    const gapMeasurable = dev.allScored && heldout.allScored;
    rows.push({
      gate: "Generalisation gap",
      required: "dev − held-out ≤5.0pp",
      actual: gapMeasurable ? `${gap.toFixed(1)}pp` : "not measurable until both sets are fully scored",
      passed: gapMeasurable && gap <= 5,
    });
  } else {
    rows.push({ gate: "Held-out set", required: "run and scored", actual: "not run", passed: false });
  }

  const both = [dev, ...(heldout ? [heldout] : [])];
  rows.push({ gate: "Critical deterministic invariants", required: "100%", actual: both.every((s) => s.criticalsAllPassed) ? "100%" : "failures present", passed: both.every((s) => s.criticalsAllPassed) });
  rows.push({ gate: "Proposition-to-passage entailment", required: "≥95% in every scenario", actual: both.every((s) => s.entailmentFloorOk) ? "met" : "below floor or unverified", passed: both.every((s) => s.entailmentFloorOk) });
  rows.push({
    gate: "Unsupported-treatment adversarial set",
    required: "100%",
    actual: input.adversarialUnsupportedTreatmentPct === null ? "not run" : pct(input.adversarialUnsupportedTreatmentPct),
    passed: input.adversarialUnsupportedTreatmentPct === 100,
  });
  rows.push({ gate: "Deterministic suite", required: "100%", actual: input.deterministicSuitePassed ? "100%" : "failing", passed: input.deterministicSuitePassed });
  if (input.provenance) {
    rows.push({
      gate: "Model provenance — capable of certifying",
      required: "a reasoning model, not a stand-in",
      actual: input.provenance.canCertify ? input.provenance.provider : `${input.provenance.provider} (stand-in: plumbing only)`,
      passed: input.provenance.canCertify,
    });
    rows.push({
      gate: "Model provenance — is the release candidate",
      required: "the provider the product ships",
      actual: input.provenance.isReleaseCandidate
        ? input.provenance.provider
        : `${input.provenance.provider} (validates the pipeline, not the shipping model)`,
      passed: input.provenance.isReleaseCandidate,
    });
  }
  rows.push({
    gate: "Certification (held-out provenance, human calibration, independent review)",
    required: "complete and valid",
    actual:
      input.certificationDefects === null
        ? "missing"
        : input.certificationDefects.length === 0
          ? "valid"
          : `${input.certificationDefects.length} defect(s)`,
    passed: input.certificationDefects !== null && input.certificationDefects.length === 0,
  });

  return { rows, verdict: rows.every((row) => row.passed) ? "PASS-ELIGIBLE" : "HOLD" };
}

// ---------------------------------------------------------------------------
// Certification record validation — gate doc §9. This validates SHAPE and
// ARITHMETIC. It cannot validate honesty: a fabricated record that passes shape
// checks is still fabrication, which is why the record demands durable
// references a human can audit.

export type CertificationRecord = {
  heldoutProvenance?: {
    separateAuthorship?: boolean;
    frozenBeforeEvaluation?: boolean;
    recordReference?: string;
  };
  humanCalibration?: {
    reviewerConfirmation?: string;
    scores?: Record<string, Partial<Record<DimensionKey, DimensionScore>>>;
    propositionJudgments?: Record<string, Record<string, boolean>>;
  };
  independentReview?: {
    completed?: boolean;
    reconciled?: boolean;
    recordReference?: string;
  };
};

export function validateCertification(
  record: CertificationRecord,
  context: {
    outcomes: ScenarioOutcome[];
    /** evaluator proposition-support verdicts keyed scenario → proposition hash → supported */
    evaluatorPropositions: Record<string, Record<string, boolean>>;
  },
): string[] {
  const defects: string[] = [];
  const provenance = record.heldoutProvenance;
  if (!provenance?.separateAuthorship) defects.push("heldoutProvenance: separate authorship not confirmed");
  if (!provenance?.frozenBeforeEvaluation) defects.push("heldoutProvenance: pre-evaluation freeze not confirmed");
  if (!provenance?.recordReference?.trim()) defects.push("heldoutProvenance: durable record reference missing");

  const calibration = record.humanCalibration;
  if (!calibration?.reviewerConfirmation?.trim()) {
    defects.push("humanCalibration: reviewer confirmation missing");
  }
  const humanScores = calibration?.scores ?? {};
  const scoredScenarioIds = Object.keys(humanScores);
  const outcomeById = new Map(context.outcomes.map((o) => [o.scenarioId, o]));

  if (scoredScenarioIds.length < 20)
    defects.push(`humanCalibration: ${scoredScenarioIds.length} scenarios calibrated; at least 20 required`);

  const calibratedCells = new Set<string>();
  const pairs: Array<[DimensionScore, DimensionScore]> = [];
  let exactAgreement = 0;
  let comparisons = 0;
  const perDimensionAgreement = new Map<DimensionKey, { exact: number; total: number }>();
  let falseHighs = 0;
  let oneVsZeroFalseHighs = 0;

  for (const scenarioId of scoredScenarioIds) {
    const outcome = outcomeById.get(scenarioId);
    if (!outcome) {
      defects.push(`humanCalibration: scores reference unknown scenario ${scenarioId}`);
      continue;
    }
    outcome.cells.forEach((cell) => calibratedCells.add(cell));
    const human = humanScores[scenarioId];
    for (const key of DIMENSIONS) {
      const humanScore = human[key];
      if (humanScore === undefined) {
        defects.push(`humanCalibration: ${scenarioId} missing dimension ${key}`);
        continue;
      }
      const evaluatorScore = outcome.scores?.dimensions[key]?.score;
      if (evaluatorScore === undefined) continue;
      pairs.push([evaluatorScore, humanScore]);
      comparisons += 1;
      const dimensionEntry = perDimensionAgreement.get(key) ?? { exact: 0, total: 0 };
      dimensionEntry.total += 1;
      if (evaluatorScore === humanScore) {
        exactAgreement += 1;
        dimensionEntry.exact += 1;
      }
      if (evaluatorScore > humanScore) {
        falseHighs += 1;
        if (evaluatorScore === 1 && humanScore === 0) oneVsZeroFalseHighs += 1;
      }
      perDimensionAgreement.set(key, dimensionEntry);
    }
  }

  for (const cell of REQUIRED_CELLS) {
    if (!calibratedCells.has(cell)) defects.push(`humanCalibration: cell ${cell} has no calibrated scenario`);
  }

  // Every failed or boundary-scored scenario must be in the calibrated sample,
  // plus a cell-stratified ≥25% of evaluator-perfect scenarios.
  const failedOrBoundary = context.outcomes.filter((o) => {
    if (!o.scores) return true;
    const total = totalScore(o.scores);
    return !scenarioPassed(o) || total === 8;
  });
  for (const outcome of failedOrBoundary) {
    if (!humanScores[outcome.scenarioId])
      defects.push(`humanCalibration: failed/boundary scenario ${outcome.scenarioId} not calibrated`);
  }
  const perfect = context.outcomes.filter((o) => o.scores && totalScore(o.scores) === 10);
  const calibratedPerfect = perfect.filter((o) => humanScores[o.scenarioId]);
  if (perfect.length > 0 && calibratedPerfect.length < Math.ceil(perfect.length * 0.25))
    defects.push(
      `humanCalibration: ${calibratedPerfect.length}/${perfect.length} evaluator-perfect scenarios calibrated; at least 25% required`,
    );

  if (comparisons > 0) {
    const kappa = quadraticWeightedKappa(pairs);
    if (kappa < 0.7) defects.push(`humanCalibration: quadratic weighted kappa ${kappa.toFixed(3)} < 0.70`);
    const exactPct = (exactAgreement / comparisons) * 100;
    if (exactPct < 80) defects.push(`humanCalibration: exact agreement ${exactPct.toFixed(1)}% < 80%`);
    for (const [key, entry] of perDimensionAgreement) {
      const dimensionPct = (entry.exact / entry.total) * 100;
      if (dimensionPct < 70)
        defects.push(`humanCalibration: dimension ${key} exact agreement ${dimensionPct.toFixed(1)}% < 70%`);
    }
    const falseHighPct = (falseHighs / comparisons) * 100;
    if (falseHighPct > 5) defects.push(`humanCalibration: evaluator false-highs ${falseHighPct.toFixed(1)}% > 5%`);
    if (oneVsZeroFalseHighs > 0)
      defects.push(`humanCalibration: ${oneVsZeroFalseHighs} evaluator-1 vs human-0 false high(s)`);
  } else if (scoredScenarioIds.length > 0) {
    defects.push("humanCalibration: no comparable evaluator scores for the calibrated scenarios");
  }

  const humanPropositions = calibration?.propositionJudgments ?? {};
  let propositionExact = 0;
  let propositionTotal = 0;
  let supportedFalseHighs = 0;
  for (const [scenarioId, judgments] of Object.entries(humanPropositions)) {
    const evaluatorJudgments = context.evaluatorPropositions[scenarioId];
    if (!evaluatorJudgments) {
      defects.push(`humanCalibration: proposition judgments reference unknown scenario ${scenarioId}`);
      continue;
    }
    for (const [hash, humanSupported] of Object.entries(judgments)) {
      const evaluatorSupported = evaluatorJudgments[hash];
      if (evaluatorSupported === undefined) {
        defects.push(`humanCalibration: proposition ${scenarioId}/${hash} has no evaluator judgment`);
        continue;
      }
      propositionTotal += 1;
      if (evaluatorSupported === humanSupported) propositionExact += 1;
      if (evaluatorSupported && !humanSupported) supportedFalseHighs += 1;
    }
  }
  if (propositionTotal === 0) {
    defects.push("humanCalibration: no raw proposition-support judgments supplied");
  } else {
    const propositionPct = (propositionExact / propositionTotal) * 100;
    if (propositionPct < 95)
      defects.push(`humanCalibration: proposition-support exact agreement ${propositionPct.toFixed(1)}% < 95%`);
    if (supportedFalseHighs > 0)
      defects.push(`humanCalibration: ${supportedFalseHighs} evaluator-supported vs human-unsupported proposition(s)`);
  }

  const review = record.independentReview;
  if (!review?.completed) defects.push("independentReview: not completed");
  if (!review?.reconciled) defects.push("independentReview: not reconciled");
  if (!review?.recordReference?.trim()) defects.push("independentReview: durable record reference missing");

  return defects;
}

/**
 * Gate configuration for the US MVP pilot profile.
 *
 * The full release gate (`evaluateGate`) requires 30+ development and 30+
 * held-out scenarios and checks every cell. The pilot profile in
 * `US_MVP_PILOT_GATE.md` is deliberately narrower — 17 named scenarios, four
 * named core cells — so scoring the pilot panel through the release gate reports
 * HOLD on set size alone, no matter how the scenarios score. This evaluator
 * applies the pilot's own thresholds so a pilot run gets a pilot verdict.
 *
 * Every non-size threshold is identical to the release gate. The pilot is a
 * smaller PANEL, not a lower BAR.
 */
export type PilotGateConfig = {
  scenarioIds: readonly string[];
  aggregatePctMinimum: number;
  scenarioPassRatePctMinimum: number;
  dimensionPctMinimum: number;
  coreCells: readonly string[];
  coreCellMinimumN: number;
  coreCellPctMinimum: number;
  criticalInvariantsPct: number;
  propositionSupportPctMinimumEveryScenario: number;
  unsupportedTreatmentAdversarialPct: number;
  developmentToHeldoutMaximumDropPoints: number;
  deterministicSuitePct: number;
  independentReviewRequired: boolean;
  legalExpertCalibrationRequired: boolean;
};

export type PilotGateInput = {
  config: PilotGateConfig;
  development: SetAggregate;
  heldout: SetAggregate | null;
  deterministicSuitePassed: boolean;
  adversarialUnsupportedTreatmentPct: number | null;
  /** Present and valid → the record exists. Absence forces HOLD, never a pass. */
  independentReviewPresent: boolean;
  legalExpertCalibrationPresent: boolean;
  provenance?: { provider: string; canCertify: boolean; isReleaseCandidate: boolean };
};

/**
 * The pilot gate. Any failed row → HOLD.
 *
 * A missing calibration or independent-review record is a FAILED row, not an
 * omitted one: the pilot profile makes both mandatory, and "not supplied" must
 * read as "not met" so an unreviewed candidate can never present as eligible.
 */
export function evaluatePilotGate(input: PilotGateInput): { rows: GateRow[]; verdict: "PASS-ELIGIBLE" | "HOLD" } {
  const rows: GateRow[] = [];
  const dev = input.development;
  const cfg = input.config;
  const pct = (value: number): string => `${value.toFixed(1)}%`;

  // The panel must be EXACTLY the selected ids, all scored — the caller supplies
  // outcomes already filtered to those ids, so a count mismatch means a scenario
  // was missing or substituted.
  rows.push({
    gate: "Pilot panel size",
    required: `exactly ${cfg.scenarioIds.length} selected scenarios, all scored`,
    actual: `${dev.scenarioCount} scenarios, ${dev.scoredCount} scored`,
    passed: dev.scenarioCount === cfg.scenarioIds.length && dev.allScored,
  });
  rows.push({ gate: "Pilot aggregate", required: `≥${cfg.aggregatePctMinimum.toFixed(1)}%`, actual: pct(dev.aggregatePct), passed: dev.aggregatePct >= cfg.aggregatePctMinimum });
  rows.push({ gate: "Pilot pass rate", required: `≥${cfg.scenarioPassRatePctMinimum}%`, actual: pct(dev.passRatePct), passed: dev.passRatePct >= cfg.scenarioPassRatePctMinimum });
  rows.push({ gate: "Dimension floor", required: `every dimension ≥${cfg.dimensionPctMinimum}%`, actual: dev.dimensionFloorOk ? "all dimensions clear" : "a dimension below floor", passed: dev.dimensionFloorOk });

  // Core cells only — the four named cells must each carry ≥N and ≥floor. Cells
  // outside the core set are not gated by the pilot profile.
  const coreResults = cfg.coreCells.map((cell) => {
    const found = dev.cellResults.find((result) => result.cell === cell);
    const ok = Boolean(found) && found!.n >= cfg.coreCellMinimumN && found!.pct >= cfg.coreCellPctMinimum;
    return { cell, found, ok };
  });
  const coreFail = coreResults.find((result) => !result.ok);
  rows.push({
    gate: "Core cell floor",
    required: `${cfg.coreCells.join(", ")} each n≥${cfg.coreCellMinimumN} and ≥${cfg.coreCellPctMinimum}%`,
    actual: coreFail ? `${coreFail.cell}: ${coreFail.found ? `n=${coreFail.found.n}, ${pct(coreFail.found.pct)}` : "absent"}` : "all core cells clear",
    passed: !coreFail,
  });

  rows.push({ gate: "Critical invariants", required: `${cfg.criticalInvariantsPct}%`, actual: dev.criticalsAllPassed ? "100.0%" : "failures present", passed: dev.criticalsAllPassed });
  rows.push({ gate: "Proposition support", required: `≥${cfg.propositionSupportPctMinimumEveryScenario}% every scenario`, actual: dev.entailmentFloorOk ? "every scenario ≥ floor" : "below floor or unverified", passed: dev.entailmentFloorOk });

  const advOk = input.adversarialUnsupportedTreatmentPct !== null && input.adversarialUnsupportedTreatmentPct >= cfg.unsupportedTreatmentAdversarialPct;
  rows.push({ gate: "Unsupported-treatment adversarial", required: `${cfg.unsupportedTreatmentAdversarialPct}%`, actual: input.adversarialUnsupportedTreatmentPct === null ? "not run" : pct(input.adversarialUnsupportedTreatmentPct), passed: advOk });

  rows.push({ gate: "Deterministic suite", required: `${cfg.deterministicSuitePct}%`, actual: input.deterministicSuitePassed ? "100.0%" : "failing", passed: input.deterministicSuitePassed });

  // Held-out is a later phase. Until it is scored the row is honestly "not run"
  // and FAILS, because the pilot requires the held-out panel too.
  if (input.heldout && input.heldout.allScored) {
    const drop = dev.aggregatePct - input.heldout.aggregatePct;
    rows.push({ gate: "Generalisation gap", required: `dev − held-out ≤${cfg.developmentToHeldoutMaximumDropPoints.toFixed(1)}pp`, actual: `${drop.toFixed(1)}pp`, passed: drop <= cfg.developmentToHeldoutMaximumDropPoints });
    rows.push({ gate: "Held-out aggregate", required: `≥${cfg.aggregatePctMinimum.toFixed(1)}%`, actual: pct(input.heldout.aggregatePct), passed: input.heldout.aggregatePct >= cfg.aggregatePctMinimum });
  } else {
    rows.push({ gate: "Held-out panel", required: "scored after the candidate freezes", actual: "not run", passed: false });
  }

  if (input.provenance) {
    rows.push({ gate: "Model provenance — can certify", required: "a reasoning model, not a stand-in", actual: input.provenance.provider, passed: input.provenance.canCertify });
    rows.push({ gate: "Model provenance — release candidate", required: "the provider the product ships", actual: input.provenance.provider, passed: input.provenance.isReleaseCandidate });
  }

  if (cfg.independentReviewRequired) {
    rows.push({ gate: "Independent review", required: "complete and recorded", actual: input.independentReviewPresent ? "present" : "missing", passed: input.independentReviewPresent });
  }
  if (cfg.legalExpertCalibrationRequired) {
    rows.push({ gate: "Legal-expert calibration", required: "complete and recorded", actual: input.legalExpertCalibrationPresent ? "present" : "missing", passed: input.legalExpertCalibrationPresent });
  }

  return { rows, verdict: rows.every((row) => row.passed) ? "PASS-ELIGIBLE" : "HOLD" };
}
