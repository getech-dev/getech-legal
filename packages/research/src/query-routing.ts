// What kind of search each issued query actually was, and what it returned.
//
// WHY. The retrieval receipt could say how many queries were issued and how many
// documents came back, but not whether the run ever asked the question a lawyer
// would ask. "24 queries, 61 sources" reads the same whether the engine looked
// up the governing section by citation and pulled the case by name, or fired
// twenty-four paraphrases of the client's sentence at a search box and ranked
// whatever fell out. Those are different pieces of research, and only one of
// them is defensible.
//
// This module classifies queries by retrieval intent and pairs each route with
// its yield, so an empty route is visible as a route never taken rather than as
// an absence of law.

import { isSubstantive } from "./evidence";
import type { LegalSource } from "./types";

export const QUERY_ROUTES = [
  /** A specific reporter, code or docket identifier: "585 U.S. 296". */
  "exact-citation",
  /** A named decision: "Carpenter v. United States". */
  "case-name",
  /** A statutory or regulatory provision by number: "5 U.S.C. § 706". */
  "statute",
  /** A doctrinal phrase in quotation marks, searched as a phrase. */
  "quoted-doctrine",
  /** Scoped to a deciding court or tribunal. */
  "court",
  /** Scoped to a jurisdiction or forum without naming a court. */
  "jurisdiction",
  /** Everything else: natural-language relevance search. */
  "general",
] as const;

export type QueryRoute = (typeof QUERY_ROUTES)[number];

export type QueryRouteMetric = {
  route: QueryRoute;
  issued: number;
  /** Documents attributed to queries on this route. */
  returned: number;
  /** …of those, the ones carrying evidence-grade primary text. */
  substantive: number;
};

const REPORTER = /\b\d+\s+(?:U\.?\s?S\.?|S\.?\s?Ct\.?|F\.?\s?\d?d|F\.?\s?App'?x|S\.?W\.?\s?\d?d|N\.?E\.?\s?\d?d|N\.?W\.?\s?\d?d|P\.?\s?\d?d|A\.?\s?\d?d|So\.?\s?\d?d|Cal\.?\s?(?:App\.?\s?)?\d?t?h?|N\.?Y\.?\s?\d?d)\s+\d+/i;
const DOCKET = /\bNo\.\s?\d{1,2}[-–]\d{2,6}\b|\b\d{2}-\d{4,5}\b/;
const STATUTE = /\b\d+\s+U\.?S\.?C\.?\s?§|\bC\.?F\.?R\.?\s?§|§+\s?\d+[\d.\-()a-z]*|\b(?:section|article|reg(?:ulation)?\.?)\s+\d+[\d.\-()a-z]*/i;
const CASE_NAME = /\b[A-Z][\w.'-]+(?:\s+[A-Z][\w.'-]+)*\s+v\.\s+[A-Z][\w.'-]+/;
const COURT = /\b(?:supreme court|court of appeals?|circuit|district court|court of chancery|superior court|appellate division|tribunal|commission)\b/i;
const JURISDICTION = /\b(?:federal|united states|u\.s\.|england|wales|scotland|northern ireland|canada|texas|california|florida|new york|delaware|ohio|georgia|pennsylvania|montana|illinois)\b/i;

/**
 * One route per query, most specific wins.
 *
 * Order matters and is not arbitrary: a query naming both a citation and a
 * court is an exact-identity lookup that happens to mention a court, and
 * counting it as a court search would overstate how precisely the run searched.
 */
export function classifyQuery(query: string): QueryRoute {
  const text = query.trim();
  if (!text) return "general";
  if (REPORTER.test(text) || DOCKET.test(text)) return "exact-citation";
  if (STATUTE.test(text)) return "statute";
  if (CASE_NAME.test(text)) return "case-name";
  // A quoted DOCTRINE, not a quoted client question. The category-query builder
  // wraps the whole issue question in quotation marks, and counting that as a
  // phrase search let the receipt imply doctrinal precision the run never used.
  // A doctrinal phrase is short and does not end in a question mark.
  const quoted = text.match(/["“]([^"”]{8,})["”]/);
  if (quoted && quoted[1].split(/\s+/).length <= 12 && !/\?\s*$/.test(quoted[1].trim())) {
    return "quoted-doctrine";
  }
  if (COURT.test(text)) return "court";
  if (JURISDICTION.test(text)) return "jurisdiction";
  return "general";
}

export type RoutedQuery = {
  query: string;
  /** Ids of documents this query is credited with returning. */
  sourceIds?: readonly string[];
};

/**
 * Route metrics for a run.
 *
 * Every route is emitted, including the ones with zero issued queries. A route
 * missing from the receipt would be indistinguishable from a route that was
 * taken and found nothing, and that is the confusion the whole receipt exists
 * to prevent.
 */
export function queryRouteMetrics(
  queries: readonly (string | RoutedQuery)[],
  sources: readonly LegalSource[],
): QueryRouteMetric[] {
  const byId = new Map(sources.map((source) => [source.id, source]));
  const blank = (): { issued: number; ids: Set<string> } => ({ issued: 0, ids: new Set() });
  const tally = new Map<QueryRoute, ReturnType<typeof blank>>(
    QUERY_ROUTES.map((route) => [route, blank()]),
  );

  for (const entry of queries) {
    const routed: RoutedQuery = typeof entry === "string" ? { query: entry } : entry;
    const bucket = tally.get(classifyQuery(routed.query))!;
    bucket.issued += 1;
    for (const id of routed.sourceIds ?? []) bucket.ids.add(id);
  }

  return QUERY_ROUTES.map((route) => {
    const bucket = tally.get(route)!;
    const returned = [...bucket.ids].map((id) => byId.get(id)).filter(Boolean) as LegalSource[];
    return {
      route,
      issued: bucket.issued,
      returned: returned.length,
      substantive: returned.filter(isSubstantive).length,
    };
  });
}

/** Routes a run never took. Read as "not searched", never as "no such law". */
export function routesNotTaken(metrics: readonly QueryRouteMetric[]): QueryRoute[] {
  return metrics.filter((metric) => metric.issued === 0).map((metric) => metric.route);
}
