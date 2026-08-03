// Paid release matrix: varied disputes across key US forums and every UK legal
// system. This exercises alignment -> lawyer confirmation -> issue retrieval ->
// synthesis -> closed-universe verification, rather than testing classifiers in
// isolation. It is intentionally not part of the routine check suite.

import { createAlignmentPlan } from "../../src/alignment/openai";
import { validateAlignmentPlan } from "../../src/alignment/validate";
import { gatherEvidence, hasCompleteIssueCoverage, selectEvidenceForSynthesis, synthesise } from "../../src/engine";
import { systemOf, type LegalSystem } from "../../src/legal-system";
import { verifyFindings, verifyMemo } from "../../src/verify";
import type { Jurisdiction } from "../../src/types";

type Scenario = {
  id: string;
  bucket: Jurisdiction;
  system: LegalSystem;
  forum: string;
  instruction: string;
  provider?: string;
};

const SCENARIOS: Scenario[] = [
  {
    id: "us-az-federal-bankruptcy",
    bucket: "us", system: "us-fed", forum: "U.S. Bankruptcy Court, D. Arizona / Ninth Circuit", provider: "courtlistener",
    instruction: "We represent the Phoenix commercial landlord. Its retail tenant filed Chapter 11, remains in possession, stopped paying rent, and has not assumed or rejected the lease. A contested motion and rejection-damages claim are expected. Research the landlord's deadlines, payment rights, remedies, damages cap, procedure, and adverse authority.",
  },
  {
    id: "us-ny-state-restrictive-covenant",
    bucket: "us", system: "us-state", forum: "New York state courts, New York County",
    instruction: "We represent a New York software salesperson sued by a former employer for an injunction enforcing a non-compete after the employee joined a competitor. The employer alleges customer solicitation and trade-secret misuse; the employee says the restraint is overbroad. Research New York state-law enforceability, injunction standards, defences, remedies, and adverse authority.",
  },
  {
    id: "us-ny-federal-bankruptcy",
    bucket: "us", system: "us-fed", forum: "U.S. Bankruptcy Court, S.D.N.Y. / Second Circuit", provider: "courtlistener",
    instruction: "We represent a Manhattan commercial landlord. Its retail tenant filed Chapter 11 in the Southern District of New York, remains in possession, stopped paying post-petition rent, and has not assumed or rejected the lease. Research the landlord's deadlines, payment rights, remedies, rejection-damages cap, procedure, controlling Second Circuit authority, contrary authority, and any issue that could change the result.",
  },
  {
    id: "us-tx-state-premises",
    bucket: "us", system: "us-state", forum: "Texas state courts, Harris County", provider: "courtlistener",
    instruction: "We represent a Houston shopping-centre owner sued after a delivery driver slipped on pooled rainwater near a loading entrance. CCTV and inspection records are disputed. Research Texas state premises-liability duties, notice, open-and-obvious issues, causation, evidence preservation, defences, and adverse authority.",
  },
  {
    id: "us-ca-state-termination",
    bucket: "us", system: "us-state", forum: "California state courts, Los Angeles County",
    instruction: "We represent a Los Angeles employee alleging termination after reporting suspected wage-record falsification. The employer says the dismissal was performance based. Research California state wrongful-termination and whistleblower elements, burdens, remedies, limitations, defences, and adverse authority.",
  },
  {
    id: "us-fl-state-insurance",
    bucket: "us", system: "us-state", forum: "Florida state courts, Miami-Dade County",
    instruction: "We represent a Miami policyholder whose property insurer delayed and partly denied a hurricane-damage claim while demanding repeated examinations. Suit is contemplated. Research Florida state breach and bad-faith issues, conditions precedent, causation, damages, defences, and adverse authority.",
  },
  {
    id: "us-il-state-biometric",
    bucket: "us", system: "us-state", forum: "Illinois state courts, Cook County",
    instruction: "We represent a Chicago warehouse worker challenging an employer's fingerprint time-clock system. Consent and retention disclosures are disputed and a putative class action is contemplated. Research Illinois state biometric-privacy liability, accrual, standing, damages, defences, and adverse authority.",
  },
  {
    id: "uk-london-ew-lease",
    bucket: "uk", system: "uk-ew", forum: "High Court in London, England and Wales",
    instruction: "We represent a London commercial tenant whose landlord says its break notice failed and claims continuing rent and dilapidations. The tenant alleges waiver and planned redevelopment. Research England and Wales law on break conditions, waiver, repair damages, mitigation, procedure, and adverse authority.",
  },
  {
    id: "uk-manchester-ew-supply",
    bucket: "uk", system: "uk-ew", forum: "Business and Property Courts in Manchester, England and Wales",
    instruction: "We represent a Manchester manufacturer sued by a supplier after terminating a long-term components agreement following repeated defects. The supplier claims wrongful termination and lost profits. Research England and Wales contract construction, termination, cure, damages, limitation clauses, procedure, and adverse authority.",
  },
  {
    id: "uk-cardiff-wales-housing",
    bucket: "uk", system: "uk-ew", forum: "County Court at Cardiff, Wales",
    instruction: "We represent a Cardiff contract-holder facing a possession claim after disputing rent increases and property condition under a Welsh occupation contract. Research the law applying in Wales, notice and possession requirements, repair obligations, remedies, defences, and adverse authority.",
  },
  {
    id: "uk-edinburgh-scotland-lease",
    bucket: "uk", system: "uk-sc", forum: "Court of Session, Edinburgh, Scotland", provider: "scotcourts",
    instruction: "We represent an Edinburgh commercial tenant defending a Court of Session claim for terminal dilapidations and rent after a disputed break notice. The landlord plans redevelopment. Research Scots law on construction, repair, waiver or personal bar, loss, redevelopment, procedure, and adverse authority.",
  },
  {
    id: "uk-belfast-ni-insolvency",
    bucket: "uk", system: "uk-ni", forum: "High Court of Justice in Northern Ireland, Belfast", provider: "judiciaryni",
    instruction: "We represent a Belfast company director threatened with proceedings after the company entered insolvent liquidation. The liquidator alleges transactions at an undervalue and wrongful conduct. Research Northern Ireland insolvency provisions, elements, limitation, remedies, defences, procedure, and adverse authority.",
  },
];

function wrongSystem(sourceSystem: LegalSystem[], expected: LegalSystem): boolean {
  if (sourceSystem.length === 0 || sourceSystem.includes("uk-wide") || sourceSystem.includes(expected)) return false;
  if (expected === "us-fed") return sourceSystem.includes("us-state");
  if (expected === "us-state") return sourceSystem.includes("us-fed");
  if (expected === "uk-ew") return sourceSystem.includes("uk-sc") || sourceSystem.includes("uk-ni");
  if (expected === "uk-sc") return sourceSystem.includes("uk-ew") || sourceSystem.includes("uk-ni");
  if (expected === "uk-ni") return sourceSystem.includes("uk-ew") || sourceSystem.includes("uk-sc");
  return false;
}

async function runScenario(scenario: Scenario) {
  const alignment = await createAlignmentPlan({
    instruction: scenario.instruction,
    jurisdictions: [scenario.bucket],
    asOfDate: new Date().toISOString().slice(0, 10),
  });
  const confirmed = validateAlignmentPlan({
    ...alignment.plan,
    schemaVersion: "alignment-v2",
    governingSystems: [scenario.system],
    forum: scenario.forum,
  });
  const gathered = await gatherEvidence(scenario.instruction, [scenario.bucket], undefined, confirmed.proposedIssues, {
    governingSystems: confirmed.governingSystems,
    namedAuthorities: confirmed.namedAuthorities,
    forum: confirmed.forum,
  });
  const coverage = gathered.retrieval.issueCoverage ?? [];
  const evidence = selectEvidenceForSynthesis(gathered.sources, coverage, 40, 120_000);
  const draft = await synthesise(scenario.instruction, evidence, undefined, coverage);
  const findings = await verifyFindings(draft.findings, gathered.sources);
  const memo = verifyMemo(draft.memo, gathered.sources);
  const wrong = gathered.sources.filter((source) => wrongSystem(systemOf(source).systems, scenario.system));
  const providerSubstantive = scenario.provider
    ? gathered.sources.filter((source) => source.provider === scenario.provider && source.excerpt.length >= 120).length
    : undefined;
  const integrityPassed = wrong.length === 0 &&
    coverage.every((issue) => issue.queries.length > 0) &&
    gathered.sources.some((source) => source.excerpt.length >= 120) &&
    (providerSubstantive === undefined || providerSubstantive > 0);
  const alignmentCorrect = alignment.plan.governingSystems.includes(scenario.system);
  const qualityPassed = alignmentCorrect &&
    !draft.insufficient &&
    findings.findings.length > 0 &&
    (memo.memo?.paragraphs.length ?? 0) > 0 &&
    hasCompleteIssueCoverage(coverage);
  const passed = integrityPassed && qualityPassed;
  return {
    id: scenario.id,
    passed,
    integrityPassed,
    qualityPassed,
    alignmentCorrect,
    aligned: alignment.plan.governingSystems,
    confirmed: confirmed.governingSystems,
    issues: coverage.map((issue) => ({ id: issue.issueId, question: issue.question, status: issue.status, queries: issue.queries.length, usable: issue.usableSourceIds.length })),
    sources: gathered.sources.length,
    substantive: gathered.sources.filter((source) => source.excerpt.length >= 120).length,
    wrongSystem: wrong.map((source) => source.title),
    providerSubstantive,
    calls: gathered.retrieval.providerCalls,
    sweeps: gathered.sweeps.map((sweep) => ({ provider: sweep.provider, status: sweep.status, found: sweep.found })),
    insufficient: draft.insufficient,
    reason: draft.insufficientReason,
    findings: findings.findings.length,
    memoParagraphs: memo.memo?.paragraphs.length ?? 0,
    dropped: findings.verification.dropped.length + memo.dropped.length,
    top: gathered.sources.slice(0, 5).map((source) => ({ title: source.title, citation: source.citation, court: source.court })),
  };
}

async function main() {
  const results = [];
  const requested = process.env.RELEASE_SCENARIO?.trim();
  const scenarios = requested ? SCENARIOS.filter((scenario) => scenario.id === requested) : SCENARIOS;
  if (scenarios.length === 0) throw new Error(`Unknown RELEASE_SCENARIO: ${requested}`);
  for (const scenario of scenarios) {
    const result = await runScenario(scenario);
    results.push(result);
    console.error(`${result.passed ? "PASS" : "FAIL"} ${result.id}: ${result.findings} findings, ${result.sources} sources`);
  }
  console.log(process.env.RELEASE_COMPACT === "true"
    ? JSON.stringify(results.map((result) => ({
        id: result.id,
        passed: result.passed,
        integrityPassed: result.integrityPassed,
        qualityPassed: result.qualityPassed,
        wrongSystem: result.wrongSystem,
        providerSubstantive: result.providerSubstantive,
        insufficient: result.insufficient,
        findings: result.findings,
        issues: result.issues,
        sweeps: result.sweeps,
      })), null, 2)
    : JSON.stringify(results, null, 2));
  if (results.some((result) => !result.passed)) process.exitCode = 1;
}

main().catch((error) => {
  console.error(error);
  process.exit(2);
});
