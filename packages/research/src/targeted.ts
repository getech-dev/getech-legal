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
// TWO REPOSITORIES PUBLISH A RESOLVER WE CAN USE, and they are the two that
// carry legislation: govinfo for the US Code and legislation.gov.uk for UK Acts.
// Case law is deliberately not here. A case name is not a resolvable address,
// the citation formats vary by court, and getting it wrong means fetching the
// wrong judgment and presenting it as the one the lawyer asked for.

import type { NamedAuthority } from "./alignment/types";
import type { Jurisdiction, LegalSource } from "./types";
import { computationalUsePermitted } from "./licensing";
import { fetchUsCodeSection } from "./providers/govinfo";
import { fetchUkProvision } from "./providers/legislation";
import { fetchStateProvision } from "./providers/open-us-law";
import { fetchUsCaseByName } from "./providers/courtlistener";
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

const JURISDICTION_OF: Record<NamedAuthority["kind"], Jurisdiction | null> = {
  "us-code": "us",
  "us-state": "us",
  "us-case": "us",
  cfr: "us",
  "uk-legislation": "uk",
  other: null,
};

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
  authorities: readonly NamedAuthority[],
  jurisdictions: readonly Jurisdiction[],
  signal?: AbortSignal,
): Promise<TargetedResult> {
  const wanted = authorities.filter((a) => {
    const jurisdiction = JURISDICTION_OF[a.kind];
    return (
      jurisdiction !== null &&
      jurisdictions.includes(jurisdiction) &&
      computationalUsePermitted(
        a.kind === "uk-legislation"
          ? "legislation"
          : a.kind === "us-state"
            ? "openuslaw"
            : a.kind === "us-case"
              ? "courtlistener"
            : "govinfo",
      )
    );
  });
  if (wanted.length === 0) return { sources: [], outcomes: [], calls: 0 };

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
                ? await fetchCfrProvision(authority.title!, authority.provision!)
              : authority.kind === "us-case"
                ? await fetchUsCaseByName(authority.caseName ?? authority.citation, signal)
            : null;
      return { authority, source };
    }),
  );

  const sources: LegalSource[] = [];
  const outcomes: TargetedOutcome[] = [];
  const seen = new Set<string>();

  wanted.forEach((authority, index) => {
    const result = settled[index];
    if (result.status === "rejected") {
      const message = result.reason instanceof Error ? result.reason.message : String(result.reason);
      outcomes.push({ citation: authority.citation, resolved: false, detail: message.slice(0, 140) });
      return;
    }
    const source = result.value.source;
    if (!source) {
      outcomes.push({
        citation: authority.citation,
        resolved: false,
        detail: "the repository has no such provision under that name",
      });
      return;
    }
    outcomes.push({ citation: authority.citation, resolved: true });
    if (seen.has(source.id)) return;
    seen.add(source.id);
    sources.push(source);
  });

  // UK resolution costs two calls (title feed, then provision); US costs one.
  const calls = wanted.reduce((n, a) => n + (a.kind === "uk-legislation" ? 2 : 1), 0);
  return { sources, outcomes, calls };
}
