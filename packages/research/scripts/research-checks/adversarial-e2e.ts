// Two live, adversarial matter runs through alignment, lawyer confirmation,
// retrieval, issue coverage, synthesis, and closed-universe verification.

import { createAlignmentPlan } from "../../src/alignment/openai";
import { validateAlignmentPlan } from "../../src/alignment/validate";
import type { AlignmentPlan } from "../../src/alignment/types";
import {
  gatherEvidence,
  selectEvidenceForSynthesis,
  synthesise,
} from "../../src/engine";
import { systemOf, type LegalSystem } from "../../src/legal-system";
import { verifyFindings, verifyMemo } from "../../src/verify";
import type { Jurisdiction } from "../../src/types";

type Scenario = {
  id: string;
  bucket: Jurisdiction;
  expectedSystem: LegalSystem;
  forum: string;
  instruction: string;
  mustRetrieveAll?: RegExp[];
  mustProvider?: string;
};

const SCENARIOS: Scenario[] = [
  {
    id: "arizona-party-a-landlord",
    bucket: "us",
    expectedSystem: "us-fed",
    forum: "United States Bankruptcy Court, District of Arizona / Ninth Circuit",
    instruction:
      "We represent Party A, Sonoran Plaza LLC, the landlord of a Phoenix retail unit. " +
      "Party B, Copper Trail Outfitters Inc., stopped paying rent and then filed Chapter 11 " +
      "in the United States Bankruptcy Court for the District of Arizona. Party B remains in " +
      "possession, has not said whether it will keep the lease, and disputes Party A's demand " +
      "for post-petition rent. Party A expects contested bankruptcy proceedings and may need " +
      "to seek relief against Party B. Research Party A's timetable, payment, rejection-damages, " +
      "and procedural options, including adverse authority. Do not assume we know the governing section.",
    mustRetrieveAll: [/11 U\.S\.C\. § 365/, /11 U\.S\.C\. § 502/],
  },
  {
    id: "scotland-party-b-tenant",
    bucket: "uk",
    expectedSystem: "uk-sc",
    forum: "Court of Session, Scotland",
    instruction:
      "We represent Party B, Caledonian Workshop Ltd, the tenant of commercial premises in " +
      "Edinburgh. Party A, Forth Estates Ltd, says Party B failed to repair the premises, served " +
      "an invalid break notice, and owes rent and terminal dilapidations. Party A threatens an " +
      "action in the Court of Session seeking payment and declarator. Party B says the landlord " +
      "waived strict compliance, the claimed works exceed the lease obligations, and the loss " +
      "is overstated because the building will be redeveloped. Research the Scots-law issues and " +
      "Party B's defences, including adverse authority.",
    mustProvider: "scotcourts",
  },
];

async function runScenario(scenario: Scenario) {
  const aligned = await createAlignmentPlan({
    instruction: scenario.instruction,
    jurisdictions: [scenario.bucket],
    asOfDate: new Date().toISOString().slice(0, 10),
  });
  // This is the server-side equivalent of the lawyer confirming/correcting the
  // compact governing-law and forum fields in the UI.
  const confirmed: AlignmentPlan = validateAlignmentPlan({
    ...aligned.plan,
    schemaVersion: "alignment-v2",
    governingSystems: [scenario.expectedSystem],
    forum: scenario.forum,
  });
  const gathered = await gatherEvidence(
    scenario.instruction,
    [scenario.bucket],
    undefined,
    confirmed.proposedIssues,
    {
      governingSystems: confirmed.governingSystems,
      namedAuthorities: confirmed.namedAuthorities,
      forum: confirmed.forum,
    },
  );
  const coverage = gathered.retrieval.issueCoverage ?? [];
  const evidence = selectEvidenceForSynthesis(gathered.sources, coverage, 40, 120_000);
  const synthesis = process.env.E2E_RETRIEVAL_ONLY === "1"
    ? { findings: [], insufficient: true, insufficientReason: "retrieval-only diagnostic", refused: false }
    : await synthesise(scenario.instruction, evidence, undefined, coverage);
  const findingCheck = await verifyFindings(synthesis.findings, gathered.sources);
  const memoCheck = verifyMemo(synthesis.memo, gathered.sources);
  const wrongSystem = gathered.sources.filter((source) => {
    const systems = systemOf(source).systems;
    if (scenario.expectedSystem === "uk-sc") {
      return systems.length > 0 && systems.every((system) => system === "uk-ew" || system === "uk-ni");
    }
    return scenario.expectedSystem === "us-fed" && systems.includes("us-state");
  });
  const mustRetrieve = (scenario.mustRetrieveAll ?? []).every((pattern) =>
    gathered.sources.some((source) => pattern.test(source.citation ?? "")),
  );
  const requiredProviderSources = scenario.mustProvider
    ? gathered.sources.filter((source) => source.provider === scenario.mustProvider && source.excerpt.length >= 120)
    : [];
  const mustProvider = scenario.mustProvider ? requiredProviderSources.length > 0 : true;
  return {
    id: scenario.id,
    alignment: {
      clientPerspective: confirmed.clientPerspective,
      systems: confirmed.governingSystems,
      forum: confirmed.forum,
      issueCount: confirmed.proposedIssues.length,
    },
    retrieval: {
      sources: gathered.sources.length,
      sweeps: gathered.sweeps.map((sweep) => ({ provider: sweep.provider, status: sweep.status, found: sweep.found, detail: sweep.detail })),
      usable: gathered.retrieval.usable,
      calls: gathered.retrieval.providerCalls,
      offSystem: gathered.retrieval.offSystem ?? 0,
      coverage: coverage.map((issue) => ({
        issueId: issue.issueId,
        status: issue.status,
        queries: issue.queries.length,
        sources: issue.sourceIds.length,
        usable: issue.usableSourceIds.length,
      })),
      wrongSystemSurvivors: wrongSystem.map((source) => source.title),
      mustRetrieve,
      mustProvider,
      requiredProviderSources: requiredProviderSources.map((source) => source.title),
      topSources: gathered.sources.slice(0, 10).map((source) => ({
        title: source.title,
        citation: source.citation,
        court: source.court,
      })),
    },
    synthesis: {
      insufficient: synthesis.insufficient,
      insufficientReason: synthesis.insufficientReason,
      draftFindings: synthesis.findings.length,
      verifiedFindings: findingCheck.findings.length,
      verifiedMemoParagraphs: memoCheck.memo?.paragraphs.length ?? 0,
      dropped: findingCheck.verification.dropped.length + memoCheck.dropped.length,
    },
  };
}

async function main() {
  const results = [];
  for (const scenario of SCENARIOS) results.push(await runScenario(scenario));
  console.log(JSON.stringify(results, null, 2));
  const failed = results.some(
    (result) =>
      !result.retrieval.mustRetrieve ||
      !result.retrieval.mustProvider ||
      result.retrieval.wrongSystemSurvivors.length > 0 ||
      result.retrieval.coverage.some((issue) => issue.queries === 0),
  );
  if (failed) process.exitCode = 1;
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
