// Routing metrics, official-source coverage, and cross-practice leakage.
//
// These three sit together because they answer one question from three sides:
// did this run search the way a lawyer would, from the sources a lawyer would
// accept, without letting one practice area's authority answer another's.

import { classifyQuery, queryRouteMetrics, routesNotTaken, QUERY_ROUTES } from "../../src/query-routing";
import { OFFICIAL_SOURCE_ROUTES, officialSourceGapDisclosures, officialSourceGaps } from "../../src/official-sources";
import { sourceRespondsToIssue } from "../../src/engine";
import type { LegalSource } from "../../src/types";
import { group, invariant, invariantTrue } from "./harness";

const source = (overrides: Partial<LegalSource>): LegalSource => ({
  id: "s",
  provider: "courtlistener",
  jurisdiction: "us",
  type: "case",
  title: "Example",
  url: "https://example.invalid",
  excerpt: "x",
  textCompleteness: "full",
  ...overrides,
});

export async function run(): Promise<void> {
  group("query routing is classified by retrieval intent");
  invariant("a reporter citation is an exact-identity lookup",
    classifyQuery("Carpenter v. United States, 585 U.S. 296"), "exact-citation");
  invariant("a docket number is an exact-identity lookup",
    classifyQuery("No. 23-60321 geofence warrant"), "exact-citation");
  invariant("a code section routes to the statute lane",
    classifyQuery("5 U.S.C. § 706 scope of review"), "statute");
  invariant("a bare section reference routes to the statute lane",
    classifyQuery("California Labor Code section 1102.6 burden"), "statute");
  invariant("a case name without a citation routes to the case lane",
    classifyQuery("Loper Bright Enterprises v. Raimondo independent judgment"), "case-name");
  invariant("a quoted phrase routes to the doctrine lane",
    classifyQuery('"substantial impairment of the value of the whole contract"'), "quoted-doctrine");
  invariant("a court-scoped search routes to the court lane",
    classifyQuery("Sixth Circuit official duties public employee"), "court");
  invariant("a jurisdiction-scoped search routes to the jurisdiction lane",
    classifyQuery("Texas deceptive advertising consumer remedies"), "jurisdiction");
  invariant("an unscoped paraphrase is a general relevance search",
    classifyQuery("can our client reject the remaining deliveries"), "general");
  // Precision ordering: a citation that also names a court is still an exact
  // lookup. Counting it as a court search would overstate the run's precision.
  invariant("exact identity outranks an incidental court mention",
    classifyQuery("Supreme Court of Texas, 241 S.W.3d 28"), "exact-citation");

  group("route metrics distinguish a route not taken from a route that found nothing");
  const metrics = queryRouteMetrics(
    [
      { query: "5 U.S.C. § 706", sourceIds: ["a"] },
      { query: "arbitrary and capricious review of the fee rule", sourceIds: ["b", "c"] },
    ],
    [
      source({ id: "a", type: "statute", excerpt: "y".repeat(900) }),
      source({ id: "b", excerpt: "z".repeat(900) }),
      source({ id: "c", excerpt: "short" }),
    ],
  );
  invariant("every route is reported, including the empty ones", metrics.length, QUERY_ROUTES.length);
  invariant("the statute route records its yield",
    metrics.find((m) => m.route === "statute"),
    { route: "statute", issued: 1, returned: 1, substantive: 1 });
  invariantTrue("a route that returned only thin text reports the shortfall",
    (metrics.find((m) => m.route === "general")?.returned ?? 0) === 2 &&
    (metrics.find((m) => m.route === "general")?.substantive ?? 0) === 1);
  invariantTrue("untaken routes are named so silence cannot read as absence",
    routesNotTaken(metrics).includes("case-name"));
  invariant("a route never taken reports zero issued, not a missing entry",
    metrics.find((m) => m.route === "exact-citation")?.issued, 0);

  group("official-source routing is declared and its gaps are visible");
  invariantTrue("every route names an official publisher",
    OFFICIAL_SOURCE_ROUTES.every((route) => route.publisher.trim().length > 0));
  invariantTrue("the federal statutory, regulatory and rulemaking publishers are routed",
    ["govinfo", "ecfr", "federalregister"].every((provider) =>
      OFFICIAL_SOURCE_ROUTES.some((route) => route.provider === provider && route.status === "routed")));
  invariantTrue("the official legislature and official court routes are present",
    ["legislation", "findcaselaw", "scotcourts", "judiciaryni", "justicelaws"].every((provider) =>
      OFFICIAL_SOURCE_ROUTES.some((route) => route.provider === provider && route.status === "routed")));
  // The one that must not be quietly true: SupremeCourt.gov is specified and
  // unbuilt, so it has to appear as a declared gap rather than be left out.
  invariantTrue("the unbuilt SupremeCourt.gov route is declared, not omitted",
    officialSourceGaps().some((route) => route.publisher === "SupremeCourt.gov" &&
      route.status === "specified-not-implemented"));
  // A deferral has to carry its evidence, or it decays into an excuse. The
  // entry must say the fallback was measured against the live index rather
  // than merely asserting it was not needed.
  invariantTrue("the SupremeCourt.gov deferral records the measurement behind it",
    officialSourceGaps().some((route) => route.publisher === "SupremeCourt.gov" &&
      /measured on \d{4}-\d{2}-\d{2}/.test(route.detail)));
  invariantTrue("CourtListener is not presented as an official publisher",
    OFFICIAL_SOURCE_ROUTES.some((route) => route.provider === "courtlistener" && route.status === "secondary-only"));
  invariantTrue("every gap disclosure refuses the absence-of-law reading",
    officialSourceGapDisclosures().every((line) => line.includes("not evidence that the authority does not exist")));

  group("cross-practice leakage: shared vocabulary is not responsiveness");
  const whistleblower = source({
    id: "wb",
    title: "California whistleblower retaliation decision",
    citation: "Cal. LAB § 1102.6",
    excerpt: "Section 1102.6 requires the employee to show the protected disclosure was a contributing factor, whereupon the employer must show by clear and convincing evidence that it would have acted the same way for legitimate independent reasons. ".repeat(4),
  });
  invariantTrue("the whistleblower source answers its own issue",
    sourceRespondsToIssue(whistleblower, "What burden governs a section 1102.6 retaliation claim?",
      "California Labor Code 1102.5 whistleblower retaliation"));
  // "Clear and convincing evidence" is shared vocabulary across family,
  // licensing, fraud and probate law. The numeric anchor is what stops the
  // whistleblower burden provision from answering an unrelated question.
  invariant("a shared standard phrase cannot carry a source into another practice",
    sourceRespondsToIssue(whistleblower,
      "What must a petitioner prove by clear and convincing evidence to terminate parental rights?",
      "termination of parental rights"),
    false);
  invariant("a source is not responsive merely because the matter named its doctrine",
    sourceRespondsToIssue(
      source({ id: "unrelated", title: "Unrelated licensing rule", citation: "Tex. Occ. Code § 301.458", excerpt: "w".repeat(900) }),
      "What burden governs a section 1102.6 retaliation claim?",
      "California Labor Code 1102.6 whistleblower retaliation"),
    false);
}
