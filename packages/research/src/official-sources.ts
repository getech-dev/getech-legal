// Which official publisher serves each kind of primary law, and which do not.
//
// WHY THIS IS A MODULE AND NOT A COMMENT. "We search official sources" is the
// kind of claim that decays quietly. A provider gets disabled, a jurisdiction
// gets added, a specified integration stays deferred for months — and none of
// that shows up anywhere a reader can see, because the run still returns
// sources and the receipt still looks full. This map makes the claim testable:
// every material class names the publisher that serves it, and an unimplemented
// route is recorded as unimplemented rather than omitted.
//
// The distinction the whole file turns on: a route that is NOT ROUTED is a gap
// in this system. It is never evidence that the law it would have carried does
// not exist.

import type { ProviderId } from "./types";

export type OfficialSourceStatus =
  /** A connected provider serves this material from the official publisher. */
  | "routed"
  /** Specified and accepted, not yet built. A visible gap, not an absence of law. */
  | "specified-not-implemented"
  /** Served only through a secondary repository, with no official-publisher route. */
  | "secondary-only";

export type OfficialSourceRoute = {
  /** The class of primary law, in the terms a lawyer would ask for it. */
  material: string;
  /** The official publisher of record. */
  publisher: string;
  provider?: ProviderId;
  status: OfficialSourceStatus;
  detail: string;
};

export const OFFICIAL_SOURCE_ROUTES: readonly OfficialSourceRoute[] = [
  {
    material: "United States Code",
    publisher: "GovInfo (U.S. Government Publishing Office)",
    provider: "govinfo",
    status: "routed",
    detail: "Sections fetched by title and provision from the official GPO corpus.",
  },
  {
    material: "Code of Federal Regulations",
    publisher: "eCFR (Office of the Federal Register)",
    provider: "ecfr",
    status: "routed",
    detail: "Current regulation text fetched by title and part from the official eCFR service.",
  },
  {
    material: "Federal Register notices and rules",
    publisher: "Federal Register (Office of the Federal Register)",
    provider: "federalregister",
    status: "routed",
    detail: "Rule and notice documents fetched from the official Federal Register API.",
  },
  {
    material: "United States Reports (Supreme Court opinions)",
    publisher: "SupremeCourt.gov",
    status: "specified-not-implemented",
    // DEFERRED ON EVIDENCE, not on effort. The spec positions this as a
    // fallback for the case where CourtListener returns incomplete text. That
    // case was measured against the live index on 2026-08-17 and did not occur:
    // all seven Supreme Court anchors the pilot relies on returned full opinion
    // text, including Chatrie at 143,436 characters seven weeks after decision,
    // which was the highest-risk case for republisher lag.
    //
    // Building it anyway would mean shipping PDF extraction plus syllabus,
    // majority, concurrence and dissent separation to solve a failure that is
    // not happening — and a separation bug there would quote a syllabus, which
    // "constitutes no part of the opinion of the Court", as the Court's
    // holding. That is a worse error than the gap.
    //
    // REVISIT WHEN any of these is observed: a Supreme Court anchor resolving
    // to snippet or metadata-only text; a decision under roughly three months
    // old failing to resolve; or a run needing the official slip revision
    // history rather than the republished text.
    // The measurement belongs in the disclosure a reader sees, not only in a
    // comment a reader never opens: a deferral that cannot show its evidence
    // reads as an excuse.
    detail:
      "Supreme Court opinions are retrieved through CourtListener. Every Supreme Court anchor the pilot relies on returned full opinion text when measured on 2026-08-17. This run did not separately compare the Court's official publication.",
  },
  {
    material: "Federal and state court opinions",
    publisher: "Free Law Project (CourtListener)",
    provider: "courtlistener",
    status: "secondary-only",
    detail:
      "Court opinions are retrieved through CourtListener, a secondary repository rather than each issuing court's website.",
  },
  {
    material: "United States state statutes",
    publisher: "State legislatures (via Open US Law corpus)",
    provider: "openuslaw",
    status: "secondary-only",
    detail:
      "State code text comes from our indexed Open US Law snapshot rather than a live request to each legislature; confirm the current official text before reliance.",
  },
  {
    material: "United Kingdom legislation",
    publisher: "legislation.gov.uk (The National Archives)",
    provider: "legislation",
    status: "routed",
    detail: "Provisions fetched by instrument and section, with the legislature's own declared extent retained.",
  },
  {
    material: "England and Wales court judgments",
    publisher: "Find Case Law (The National Archives)",
    provider: "findcaselaw",
    status: "routed",
    detail: "Official judgment text from the court service's own publication platform.",
  },
  {
    material: "Scottish court opinions",
    publisher: "Scottish Courts and Tribunals Service",
    provider: "scotcourts",
    status: "routed",
    detail: "Opinions from the official Scottish courts publication service.",
  },
  {
    material: "Northern Ireland court judgments",
    publisher: "Judiciary NI",
    provider: "judiciaryni",
    status: "routed",
    detail: "Judgments from the official Northern Ireland judiciary publication service.",
  },
  {
    material: "Canadian federal legislation",
    publisher: "Justice Laws Website (Department of Justice Canada)",
    provider: "justicelaws",
    status: "routed",
    detail: "Consolidated Acts and regulations from the official federal source.",
  },
  {
    material: "European Union law",
    publisher: "EUR-Lex (Publications Office of the European Union)",
    provider: "eurlex",
    status: "routed",
    detail: "Engaged only where a plan positively says EU law governs.",
  },
  {
    material: "European Convention on Human Rights case law",
    publisher: "HUDOC (European Court of Human Rights)",
    provider: "hudoc",
    status: "routed",
    detail: "Strasbourg judgments from the Court's own database. Kept separate from EU law.",
  },
];

/** Routes with no official-publisher path. Read as system gaps, never as absent law. */
export function officialSourceGaps(): OfficialSourceRoute[] {
  return OFFICIAL_SOURCE_ROUTES.filter((route) => route.status !== "routed");
}

/** One line per gap, phrased so it cannot be read as a finding about the law. */
export function officialSourceGapDisclosures(): string[] {
  return officialSourceGaps().map((route) =>
    // Spelled out rather than implied. A reader who meets a coverage gap must
    // not be able to read it as a finding that no such authority exists — that
    // is the single most damaging misreading this product can produce.
    `${route.material}: ${route.detail} This describes source coverage. It is not evidence that the authority does not exist, and says nothing about its effect.`,
  );
}
