// The targeted lane: fetch the authority the lawyer named, instead of hoping a
// search finds it.
//
// THE MEASUREMENT THAT FORCED THIS. A Phoenix Chapter 11 matter, phrased the way
// a client describes it, retrieved 90 sources across four repositories. The
// governing provision — 11 U.S.C. § 365 — was not among them. Not buried, not
// ranked low: absent. The same question asked as a narrow statutory phrase put
// it at rank 1 from 14 sources, and asked by section number put it at rank 42 of
// 66. Retrieval quality was swinging on phrasing, and no amount of filtering or
// re-ranking retrieves a document that was never fetched.
//
// So when the plan carries an authority the lawyer named, it is fetched
// directly. This lane is additive — it never replaces the sweeps, because the
// authorities a lawyer already knows about are rarely the whole answer, and a
// system that only returns what it was told about is a very expensive
// photocopier.
//
// Each supported authority class is resolved against an approved repository:
// legislation by provision, and US cases by a conservative exact-name match.
// A supplied document is therefore a lead, never self-authenticating evidence.

import type { NamedAuthority } from "./alignment/types";
import type { AuthorityCategory, Jurisdiction, LegalSource } from "./types";
import { computationalUsePermitted } from "./licensing";
import { fetchUsCodeSection } from "./providers/govinfo";
import { fetchUkProvision } from "./providers/legislation";
import { fetchStateProvision } from "./providers/open-us-law";
import { courtListenerErrorDetail, fetchOpinionText, fetchUsCaseByName } from "./providers/courtlistener";
import { fetchCfrProvision } from "./providers/ecfr";

export type TargetedOutcome = {
  citation: string;
  /** Fetched and usable. */
  resolved: boolean;
  /** Why not, when not. Shown to the reader — a silent miss is the failure mode. */
  detail?: string;
};

export type TargetedResult = {
  sources: LegalSource[];
  outcomes: TargetedOutcome[];
  /** Provider calls this lane actually made, for the run's load budget. */
  calls: number;
};

/** Internal reviewed seeds may classify a resolved source's research roles. */
export type ReviewedNamedAuthority = NamedAuthority & {
  /** A curated official URL observed in a hosted search response. Internal only. */
  officialUrl?: string;
  authorityRoles?: AuthorityCategory[];
  authorityRoleReview?: LegalSource["authorityRoleReview"];
  /**
   * The state whose own courts decided this, when the seed is state authority.
   *
   * Declared rather than derived. A citation string carries the court in a
   * parenthetical, and reading it back out means pattern-matching reporters —
   * which is guessing about the one fact that decides whether the authority
   * belongs in the matter at all. Federal seeds leave this unset and are never
   * filtered by forum: a circuit reading of a national rule travels.
   */
  seedState?: string;
};

const JURISDICTION_OF: Record<NamedAuthority["kind"], Jurisdiction | null> = {
  "us-code": "us",
  "us-state": "us",
  "us-case": "us",
  cfr: "us",
  "uk-legislation": "uk",
  other: null,
};

function fetchable(authority: NamedAuthority): boolean {
  return authority.kind === "uk-legislation"
    ? Boolean(authority.instrument && authority.provision)
    : authority.kind === "us-code" || authority.kind === "cfr"
      ? Boolean(authority.title && authority.provision)
      : authority.kind === "us-case"
        ? Boolean(authority.caseName)
        : authority.kind === "us-state"
          // The state resolver itself refuses prose and requires a numbered
          // citation. Classify that here too so an incomplete state-law lead
          // becomes a zero-call unresolved outcome rather than a DB lookup.
          ? authority.citation.length <= 120 && /\d/.test(authority.citation)
          : false;
}

function permitted(authority: NamedAuthority): boolean {
  return computationalUsePermitted(
    authority.kind === "uk-legislation"
      ? "legislation"
      : authority.kind === "us-state"
        ? "openuslaw"
        : authority.kind === "us-case"
          ? "courtlistener"
          : "govinfo",
  );
}

/**
 * The lane. Never throws: a repository that will not answer must degrade this
 * run's precision, not end it.
 *
 * Each miss is recorded with a reason rather than dropped. A lawyer who wrote
 * "s. 178 Insolvency Act 1986" into their instruction and gets a brief that does
 * not mention it needs to know whether it was considered and rejected or never
 * arrived, and those are not the same fact.
 */
export async function fetchNamedAuthorities(
  authorities: readonly ReviewedNamedAuthority[],
  jurisdictions: readonly Jurisdiction[],
  signal?: AbortSignal,
): Promise<TargetedResult> {
  const reportable = authorities.filter((a) => {
    const jurisdiction = JURISDICTION_OF[a.kind];
    return jurisdiction === null || jurisdictions.includes(jurisdiction);
  });
  if (reportable.length === 0) return { sources: [], outcomes: [], calls: 0 };
  const wanted = reportable.filter((authority) => fetchable(authority) && permitted(authority));

  const settled = await Promise.allSettled(
    wanted.map(async (authority): Promise<{ authority: NamedAuthority; source: LegalSource | null }> => {
      const source =
        authority.kind === "uk-legislation"
          ? await fetchUkProvision(authority.instrument!, authority.provision!, signal)
          : authority.kind === "us-code"
            ? await fetchUsCodeSection(authority.title!, authority.provision!, signal)
            : authority.kind === "us-state"
              ? await fetchStateProvision(authority.citation)
              : authority.kind === "cfr"
                ? await fetchCfrProvision(authority.title!, authority.provision!, signal)
              : authority.kind === "us-case"
                ? await (async () => {
                    const metadata = await fetchUsCaseByName(
                      authority.caseName ?? authority.citation,
                      signal,
                      authority.citation,
                    );
                    if (!metadata) return null;
                    const text = await fetchOpinionText(
                      metadata.id,
                      signal,
                    );
                    // A matched cluster is discovery, not resolution. The
                    // targeted outcome promises "fetched and usable", so make
                    // that true here instead of hoping the general deepening
                    // budget later selects the lawyer's load-bearing case.
                    if (text.trim().length <= 700) {
                      throw new Error("matched case metadata but full opinion text was unavailable");
                    }
                    return { ...metadata, excerpt: text, textCompleteness: "full" as const };
                  })()
            : null;
      return { authority, source };
    }),
  );

  const sources: LegalSource[] = [];
  const outcomes: TargetedOutcome[] = reportable.flatMap((authority) => {
    if (!fetchable(authority)) return [{
      citation: authority.citation,
      resolved: false,
      detail: "the supplied citation is insufficient to verify against an approved repository; no authority was guessed",
    }];
    if (!permitted(authority)) return [{
      citation: authority.citation,
      resolved: false,
      detail: "the approved repository is not licensed or enabled for computational use in this environment",
    }];
    return [];
  });
  const seen = new Set<string>();

  wanted.forEach((authority, index) => {
    const result = settled[index];
    if (result.status === "rejected") {
      outcomes.push({ citation: authority.citation, resolved: false, detail: courtListenerErrorDetail(result.reason) });
      return;
    }
    const source = result.value.source;
    if (!source) {
      outcomes.push({
        citation: authority.citation,
        resolved: false,
        detail:
          authority.kind === "us-case"
            ? "the repository has no opinion matching that supplied case name"
            : "the repository has no such provision under that supplied citation",
      });
      return;
    }
    outcomes.push({ citation: authority.citation, resolved: true });
    if (seen.has(source.id)) return;
    seen.add(source.id);
    sources.push({
      ...source,
      retrievalMode: "targeted",
      authorityRoles: authority.authorityRoles ? [...authority.authorityRoles] : source.authorityRoles,
      authorityRoleReview: authority.authorityRoleReview ?? source.authorityRoleReview,
    });
  });

  // UK resolution costs two calls (title feed, then provision). A US case also
  // costs two: exact-name discovery plus the opinion-text fetch that makes the
  // "resolved" outcome true. Statutes and regulations cost one.
  const calls = wanted.reduce(
    (n, a) => n + (a.kind === "uk-legislation" || a.kind === "us-case" ? 2 : 1),
    0,
  );
  return { sources, outcomes, calls };
}
