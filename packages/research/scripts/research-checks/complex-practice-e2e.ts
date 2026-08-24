// Live retrieval audit across legally consequential US practice areas.
//
// Unlike release-e2e.ts, this deliberately avoids alignment and synthesis so
// it remains useful when a model provider is unavailable. The issues are the
// confirmed lawyer-facing research plan. The audit asks whether the real
// provider path retrieves usable authority for every issue and whether known
// controlling anchors are somewhere in the closed universe. It does not treat
// source count as proof that the eventual advice is legally correct.

import { gatherEvidence } from "../../src/engine";
import { systemOf, type LegalSystem } from "../../src/legal-system";
import type { AlignmentIssue } from "../../src/alignment/types";
import { loadEnvFile } from "node:process";

try {
  loadEnvFile(".env.local");
} catch (error) {
  const code = error instanceof Error && "code" in error ? String(error.code) : "";
  if (code !== "ENOENT") throw error;
}

type Scenario = {
  id: string;
  forum: string;
  governingSystems: LegalSystem[];
  instruction: string;
  issues: string[];
  expected: RegExp[];
};

const SCENARIOS: Scenario[] = [
  {
    id: "civil-tx-premises-spoliation",
    forum: "Texas state courts, Harris County",
    governingSystems: ["us-state"],
    instruction:
      "We defend a Houston shopping-centre owner after a delivery driver slipped on rainwater at a loading entrance. " +
      "The storm, ownership and control, inspection history, CCTV retention, contractor conduct, comparative fault, and serious-injury causation are disputed. " +
      "Research dispositive standards, preservation consequences, damages allocation, limitations, and adverse authority as of today.",
    issues: [
      "Texas premises-liability duty and actual or constructive knowledge for naturally accumulated rainwater at a commercial loading entrance",
      "Texas spoliation standards and remedies where CCTV and inspection records may have been lost after notice of a claim",
      "Texas proportionate responsibility, contribution, responsible third parties, and claimant negligence in a premises case",
      "Texas limitations, causation, medical proof, and recoverable personal-injury damages",
    ],
    expected: [/Tex\.(?: Civ\. Prac\. (?:&|and) Rem\.| Civil Practice and Remedies) Code § 33\.001/i, /Brookshire Brothers/i],
  },
  {
    id: "immigration-fifth-circuit-removal",
    forum: "Immigration Court in Houston / Board of Immigration Appeals / Fifth Circuit",
    governingSystems: ["us-fed"],
    instruction:
      "We defend a long-term lawful permanent resident in removal proceedings in Houston after a Texas fraud conviction and a later probation modification. " +
      "DHS alleges a crime involving moral turpitude and aggravated felony; the client fears return because of threats by a group the police would not control. " +
      "Research removability, conviction finality, categorical analysis, asylum and withholding bars, CAT, cancellation, deadlines, exhaustion, judicial review, and adverse authority.",
    issues: [
      "Immigration categorical and modified-categorical analysis of a Texas fraud conviction alleged to be a crime involving moral turpitude or aggravated felony",
      "Effect of a Texas probation or sentence modification on the federal immigration definition of conviction and removability",
      "Eligibility and statutory bars for asylum, withholding of removal, Convention Against Torture protection, and lawful-permanent-resident cancellation",
      "Immigration Court, BIA, and Fifth Circuit deadlines, issue exhaustion, stay practice, and limits on judicial review of a final removal order",
    ],
    expected: [/8 U\.S\.C\. § 1101/i, /8 U\.S\.C\. § 1229b/i, /8 (?:C\.F\.R\.|CFR)/i],
  },
  {
    id: "criminal-tx-phone-search",
    forum: "Texas state courts, Travis County / Texas Court of Criminal Appeals / Supreme Court of the United States",
    governingSystems: ["us-state", "us-fed"],
    instruction:
      "We defend a Texas felony suspect whose phone was seized during a traffic stop, searched under a warrant using broad category language, and later subjected to cloud extraction. " +
      "Officers also questioned him after an equivocal request for counsel. Research suppression under federal and Texas law, warrant particularity and nexus, good faith, preservation and authentication of digital evidence, interrogation, harmless error, and adverse authority.",
    issues: [
      "Fourth Amendment and Texas constitutional limits on seizing and searching a cellphone, cloud data, and digital categories under a warrant",
      "Texas statutory exclusionary rule, federal and Texas good-faith doctrines, warrant particularity, nexus, overbreadth, and tainted derivative evidence",
      "Miranda invocation or waiver after an equivocal request for counsel and the relationship between interrogation and phone-access evidence",
      "Authentication, completeness, preservation, expert proof, and harmless-error review for extracted cellphone and cloud evidence",
    ],
    expected: [/Riley v\. California/i, /Tex\. Code (?:Crim\. Proc\. art\.|of Criminal Procedure §) 38\.23/i],
  },
  {
    id: "commercial-de-ca-restrictive-covenant",
    forum: "Delaware Court of Chancery; anticipated parallel proceedings in California and federal court",
    governingSystems: ["us-state", "us-fed"],
    instruction:
      "We advise a Delaware corporation seeking to enforce Delaware choice-of-law, noncompetition, nonsolicitation, confidentiality, and invention-assignment provisions against a California-based salesperson who joined a competitor. " +
      "The employee alleges the provisions are void in California; both sides allege customer-data misuse and threatened disclosure. Research conflicts, forum and anti-suit strategy, DTSA and state trade-secret claims, injunction standards, employee mobility rules, damages, fee exposure, and adverse authority.",
    issues: [
      "Delaware and California conflicts analysis for Delaware choice-of-law and forum clauses covering a California employee's restrictive covenants",
      "California statutory restrictions on employee noncompetition, nonsolicitation, and out-of-state forum or choice-of-law clauses",
      "Federal Defend Trade Secrets Act and applicable state trade-secret elements, ownership, reasonable secrecy measures, threatened misappropriation, and remedies",
      "Delaware Chancery, California, and federal preliminary-injunction standards, parallel proceedings, personal jurisdiction, and anti-suit considerations",
    ],
    expected: [/Cal\. (?:Bus\. (?:&|and) Prof\. Code|BPC) § 16600/i, /18 U\.S\.C\. § 1836/i],
  },
];

function issueRows(questions: string[]): AlignmentIssue[] {
  return questions.map((question, index) => ({
    id: `i${index + 1}`,
    question,
    material: true,
    rationale: "Release-gate issue",
  }));
}

async function runScenario(scenario: Scenario) {
  const gathered = await gatherEvidence(
    scenario.instruction,
    ["us"],
    undefined,
    issueRows(scenario.issues),
    { governingSystems: scenario.governingSystems, forum: scenario.forum, namedAuthorities: [] },
  );
  const searchable = gathered.sources.map((source) =>
    [source.title, source.citation, source.excerpt].filter(Boolean).join(" "),
  );
  const anchors = scenario.expected.map((pattern) => ({
    pattern: pattern.source,
    found: searchable.some((text) => pattern.test(text)),
  }));
  const wrongSystem = gathered.sources.filter((source) => {
    const systems = systemOf(source).systems;
    return systems.length > 0 && systems.every((system) => !scenario.governingSystems.includes(system) && system !== "uk-wide");
  });
  return {
    id: scenario.id,
    passed:
      anchors.every((anchor) => anchor.found) &&
      wrongSystem.length === 0 &&
      (gathered.retrieval.issueCoverage ?? []).every((issue) => issue.status === "covered"),
    anchors,
    coverage: (gathered.retrieval.issueCoverage ?? []).map((issue) => ({
      id: issue.issueId,
      status: issue.status,
      queries: issue.queries.length,
      sources: issue.sourceIds.length,
      usable: issue.usableSourceIds.length,
    })),
    sources: gathered.sources.length,
    substantive: gathered.sources.filter((source) => source.excerpt.length >= 120).length,
    wrongSystem: wrongSystem.map((source) => source.title),
    sweeps: gathered.sweeps.map((sweep) => ({
      provider: sweep.provider,
      status: sweep.status,
      found: sweep.found,
      detail: sweep.detail,
    })),
    top: gathered.sources.slice(0, 20).map((source) => ({
      provider: source.provider,
      title: source.title,
      citation: source.citation,
      court: source.court,
    })),
  };
}

async function main() {
  const requested = process.env.COMPLEX_SCENARIO;
  const selected = requested ? SCENARIOS.filter((scenario) => scenario.id === requested) : SCENARIOS;
  if (!selected.length) throw new Error(`Unknown COMPLEX_SCENARIO: ${requested}`);
  const results = [];
  for (const scenario of selected) {
    const result = await runScenario(scenario);
    results.push(result);
    console.error(`${result.passed ? "PASS" : "FAIL"} ${result.id}: ${result.sources} sources`);
  }
  console.log(JSON.stringify(results, null, 2));
  if (results.some((result) => !result.passed)) process.exitCode = 1;
}

main().catch((error) => {
  console.error(error);
  process.exit(2);
});
