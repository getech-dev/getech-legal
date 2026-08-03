import { group, invariant, invariantTrue } from "./harness";
import { validateAlignmentPlan } from "../../src/alignment/validate";
import { introducedFromExtractions } from "../../src/alignment/safety";
import type { ExtractedCitation } from "../../src/cite-extract";

export async function run(): Promise<void> {
  group("Research alignment");

  const valid = validateAlignmentPlan({
    understanding: "Assess whether the proposed claim is available.",
    jurisdictions: ["uk", "ca", "unknown"],
    clientPerspective: "Claimant",
    proceduralPosture: "Pre-action",
    asOfDate: "2026-07-30",
    outputMode: "predictive",
    suppliedFacts: [
      { id: "f-1", text: "The agreement was signed in March.", material: true },
    ],
    assumptions: [
      { id: "a-1", text: "England and Wales governs.", material: true },
    ],
    proposedIssues: [
      {
        id: "issue-1",
        question: "What claim, if any, is available?",
        material: true,
        rationale: "The requested relief depends on the available cause of action.",
      },
    ],
    exclusions: ["Quantum"],
    ambiguities: [],
    recommendation: "confirm",
  });

  invariant("withholds coming-soon jurisdiction", valid.jurisdictions, ["uk"]);
  invariant("preserves fact provenance", valid.suppliedFacts[0]?.origin, "user-supplied");
  invariant("preserves assumption provenance", valid.assumptions[0]?.origin, "system-assumption");

  const missingJurisdiction = validateAlignmentPlan({
    understanding: "Determine whether the client can sue.",
    jurisdictions: [],
    clientPerspective: "",
    proceduralPosture: "",
    asOfDate: "not-a-date",
    outputMode: "unknown",
    suppliedFacts: [],
    assumptions: [],
    proposedIssues: [
      {
        id: "issue",
        question: "What claim, if any, is available?",
        material: true,
        rationale: "The instruction does not identify a cause of action.",
      },
    ],
    exclusions: [],
    ambiguities: [],
    recommendation: "proceed",
  });

  invariant(
    "missing jurisdiction blocks research",
    missingJurisdiction.recommendation,
    "clarification-required",
  );
  invariantTrue(
    "missing jurisdiction creates a focused question",
    missingJurisdiction.ambiguities.some((item) => item.id === "ambiguity-jurisdiction"),
  );

  let rejected = false;
  try {
    validateAlignmentPlan({
      understanding: "Test",
      jurisdictions: ["uk"],
      proposedIssues: [],
    });
  } catch {
    rejected = true;
  }
  invariantTrue("rejects a plan with no issues", rejected);

  const noCatchAllAdverse = validateAlignmentPlan({
    understanding: "Research a Texas premises-liability defence.",
    jurisdictions: ["us"],
    suppliedFacts: [], assumptions: [], exclusions: [], ambiguities: [], recommendation: "proceed",
    proposedIssues: [
      { id: "duty", question: "What duty applies?", material: true, rationale: "Element" },
      { id: "adverse", question: "What adverse authority bears on all preceding issues?", material: true, rationale: "Counterauthority" },
    ],
  });
  invariant(
    "a catch-all adverse-authority row cannot duplicate the substantive issue tree",
    noCatchAllAdverse.proposedIssues.map((issue) => issue.id),
    ["duty"],
  );
  const scopedAdverse = validateAlignmentPlan({
    understanding: "Research a disputed point.", jurisdictions: ["us"], suppliedFacts: [], assumptions: [], exclusions: [], ambiguities: [], recommendation: "proceed",
    proposedIssues: [
      { id: "duty", question: "What duty applies?", material: true, rationale: "Element" },
      { id: "adverse", question: "What adverse authority rejects the necessary-use exception?", material: true, rationale: "Scoped counterauthority" },
    ],
  });
  invariant(
    "a genuinely scoped adverse-authority issue is preserved",
    scopedAdverse.proposedIssues.map((issue) => issue.id),
    ["duty", "adverse"],
  );

  const insolvencyAct: ExtractedCitation = {
    raw: "Insolvency Act 1986",
    family: "uk-act",
    instrument: "Insolvency Act 1986",
    pinpoint: null,
  };
  invariant(
    "blocks an authority introduced by the planner",
    introducedFromExtractions([insolvencyAct], []),
    ["Insolvency Act 1986"],
  );
  invariant(
    "allows an authority supplied by the lawyer",
    introducedFromExtractions([insolvencyAct], [insolvencyAct]),
    [],
  );
  invariant(
    "compares authority identity rather than typography",
    introducedFromExtractions(
      [{ ...insolvencyAct, raw: "the INSOLVENCY ACT 1986" }],
      [{ ...insolvencyAct, instrument: "The Insolvency Act 1986" }],
    ),
    [],
  );
  invariant(
    "allows section and s. spelling variants supplied by the lawyer",
    introducedFromExtractions(
      [{
        raw: "section 178",
        family: "other",
        instrument: "section 178",
        pinpoint: "s 178",
      }],
      [],
      "Review s. 178 of the Insolvency Act.",
    ),
    [],
  );
  invariant(
    "does not mistake supplied party names for a remembered case",
    introducedFromExtractions(
      [{
        raw: "Northstar v Harborne",
        family: "other",
        instrument: "Northstar v Harborne",
        pinpoint: null,
      }],
      [],
      "Northstar has a contractual dispute with Harborne.",
    ),
    [],
  );
  invariant(
    "still blocks a formal citation added around supplied party names",
    introducedFromExtractions(
      [{
        raw: "Northstar v Harborne [2020] EWCA Civ 99",
        family: "uk-neutral",
        instrument: "Northstar v Harborne [2020] EWCA Civ 99",
        pinpoint: null,
      }],
      [],
      "Northstar has a contractual dispute with Harborne.",
    ),
    ["Northstar v Harborne [2020] EWCA Civ 99"],
  );
}
