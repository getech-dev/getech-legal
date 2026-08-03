// CourtListener (Free Law Project) — US case law search + citation validation.
// Docs: https://www.courtlistener.com/help/api/rest/
// Works unauthenticated at a lower rate limit; COURTLISTENER_API_TOKEN raises it.

import type { LegalSource, SourceNote } from "../types";

const BASE = "https://www.courtlistener.com/api/rest/v4";
const TIMEOUT_MS = 15_000;

function headers(): HeadersInit {
  // Current Free Law Project terms require product/team users of account
  // credentials to arrange appropriate access. Do not send a personal token
  // merely because one happens to exist in the deployment environment.
  const token =
    process.env.COURTLISTENER_COMMERCIAL_ACCESS_APPROVED === "true"
      ? process.env.COURTLISTENER_API_TOKEN
      : undefined;
  return {
    "Content-Type": "application/json",
    ...(token ? { Authorization: `Token ${token}` } : {}),
  };
}

type SearchResult = {
  cluster_id?: number;
  caseName?: string;
  citation?: string[] | null;
  court?: string;
  dateFiled?: string;
  absolute_url?: string;
  /** ALWAYS null on v4 search results. The text is on the nested opinions. */
  snippet?: string;
  opinions?: Array<{ id?: number; snippet?: string; type?: string }>;
  /** "Published" / "Unpublished" — whether it can be cited as precedent. */
  status?: string;
  docketNumber?: string;
  /** How many later opinions cite this one. Present as a number, 0 included. */
  citeCount?: number;
  judge?: string;
};

/**
 * Reader metadata, never evidence.
 *
 * Whether an opinion is precedential decides whether it can be cited at all,
 * and the docket number is how it is pulled from the court's own record — both
 * change what a lawyer does with the case, and neither is something the model
 * should be reasoning from. See `SourceNote`.
 */
function opinionNotes(r: SearchResult): SourceNote[] | undefined {
  const notes: SourceNote[] = [];
  if (r.status) notes.push({ label: "Status", value: r.status });

  // Ordered by what changes a lawyer's decision: can I cite it, how much weight
  // does it carry, who decided it, how do I pull it from the court's record.
  //
  // Zero is reported rather than hidden. "Never cited since" is a real fact
  // about a case's weight, and suppressing it would leave the reader unable to
  // tell an uncited decision from one we simply had no figure for.
  if (typeof r.citeCount === "number") {
    notes.push({
      label: "Cited by",
      value: r.citeCount === 0 ? "no later opinions" : `${r.citeCount} later opinion${r.citeCount === 1 ? "" : "s"}`,
    });
  }

  const judge = (r.judge ?? "").trim();
  if (judge) notes.push({ label: "Judge", value: judge });

  if (r.docketNumber) notes.push({ label: "Docket", value: r.docketNumber });
  return notes.length > 0 ? notes : undefined;
}

export async function searchUsCaseLaw(query: string, limit = 8): Promise<LegalSource[]> {
  const url = `${BASE}/search/?type=o&order_by=score%20desc&q=${encodeURIComponent(query)}`;
  const res = await fetch(url, {
    headers: headers(),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`CourtListener search HTTP ${res.status}`);
  const data = (await res.json()) as { results?: SearchResult[] };
  const results = data.results ?? [];

  return results.slice(0, limit).map((r, i) => ({
    id: `cl-${r.cluster_id ?? `x${i}`}`,
    provider: "courtlistener" as const,
    jurisdiction: "us" as const,
    type: "case" as const,
    title: r.caseName || "Untitled opinion",
    citation: Array.isArray(r.citation) && r.citation.length ? r.citation[0] : undefined,
    court: r.court,
    date: r.dateFiled,
    url: r.absolute_url
      ? `https://www.courtlistener.com${r.absolute_url}`
      : "https://www.courtlistener.com",
    // The top-level `snippet` on a v4 search result is always null — verified
    // against the live API. The text sits on the nested opinion record, which
    // is why every US case came back with an empty excerpt.
    excerpt: stripHtml(r.opinions?.find((o) => o.snippet)?.snippet || r.snippet || "").slice(0, 700),
    meta: opinionNotes(r),
    citedBy: typeof r.citeCount === "number" ? r.citeCount : undefined,
    precedentialStatus: r.status?.trim().toLowerCase() || undefined,
  }));
}

/**
 * The full text of an opinion — up to a few hundred thousand characters.
 * `plain_text` is the reliable field; `html_with_citations` is populated more
 * often for older imports, so it is the fallback with tags stripped.
 */
export async function fetchOpinionText(clusterId: string): Promise<string> {
  const id = clusterId.replace(/^cl-/, "");
  if (!/^\d+$/.test(id)) return "";
  const res = await fetch(`${BASE}/opinions/?cluster=${id}`, {
    headers: headers(),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`CourtListener opinions HTTP ${res.status}`);
  const data = (await res.json()) as {
    results?: Array<{ plain_text?: string; html_with_citations?: string; html?: string }>;
  };
  for (const opinion of data.results ?? []) {
    const plain = (opinion.plain_text ?? "").trim();
    if (plain.length > 0) return plain;
    const html = (opinion.html_with_citations ?? opinion.html ?? "").trim();
    if (html.length > 0) return stripHtml(html);
  }
  return "";
}

// POST text → CourtListener extracts every legal citation in it and looks each
// up against its database. status 200 = matched, 404 = no such citation.
// This is the enforcement backbone for "no citation no mention" on the US side.
export type CitationCheck = {
  citation: string;
  matched: boolean;
};

export async function lookupCitationsInText(text: string): Promise<CitationCheck[]> {
  const res = await fetch(`${BASE}/citation-lookup/`, {
    method: "POST",
    headers: headers(),
    body: JSON.stringify({ text: text.slice(0, 5_000) }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`CourtListener citation-lookup HTTP ${res.status}`);
  const data = (await res.json()) as Array<{
    citation?: string;
    status?: number;
    clusters?: unknown[];
  }>;
  if (!Array.isArray(data)) return [];
  return data.map((entry) => ({
    citation: entry.citation ?? "",
    matched: entry.status === 200 && Array.isArray(entry.clusters) && entry.clusters.length > 0,
  }));
}

function stripHtml(s: string): string {
  return s.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
}

export function courtListenerConnected(): { connected: boolean; detail: string } {
  const token = process.env.COURTLISTENER_API_TOKEN;
  const approved = process.env.COURTLISTENER_COMMERCIAL_ACCESS_APPROVED === "true";
  return token && approved
    ? { connected: true, detail: "Authenticated — search + citation validation" }
    : {
        connected: false,
        detail:
          token && !approved
            ? "Search metadata works, but full opinions are withheld pending approved product access"
            : "Search metadata works, but full opinions and authenticated citation validation are not configured",
      };
}
