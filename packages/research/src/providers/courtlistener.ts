// CourtListener (Free Law Project) — US case law search + citation validation.
// Docs: https://www.courtlistener.com/help/api/rest/
// Works unauthenticated at a lower rate limit; COURTLISTENER_API_TOKEN raises it.

import type { LegalSource, SourceNote } from "../types";
import { createRollingWindowLimiter, humanWait, waitWithAbort } from "./rate-limit";
import { sharedRateBudget } from "./rate-budget-store";

const BASE = "https://www.courtlistener.com/api/rest/v4";
const TIMEOUT_MS = 15_000;
const MAX_QUEUE_WAIT_MS = 75_000;

function positiveInteger(name: string, fallback: number): number {
  const value = Number(process.env[name]);
  return Number.isInteger(value) && value > 0 ? value : fallback;
}

// Sized just under the account quota (10/minute, 75/hour, 300/day) so the
// retry-after path and clock drift do not push us past it. The quota only
// applies to authenticated calls, so these limits are generous for anonymous
// ones — see headers() below.
//
// The count is shared across processes through Postgres, because CourtListener
// meters per ACCOUNT and we run more than one process against one account. With
// no database reachable this degrades to counting in this process alone; the
// numbers below are then a per-process allowance rather than an account one.
const limiter = createRollingWindowLimiter([
  { max: positiveInteger("COURTLISTENER_REQUESTS_PER_MINUTE", 9), windowMs: 60_500, label: "per-minute" },
  { max: positiveInteger("COURTLISTENER_REQUESTS_PER_HOUR", 70), windowMs: 3_600_500, label: "hourly" },
  { max: positiveInteger("COURTLISTENER_REQUESTS_PER_DAY", 285), windowMs: 86_400_500, label: "daily" },
], MAX_QUEUE_WAIT_MS, () => sharedRateBudget("courtlistener"), () => {
  const authenticated = Boolean(process.env.COURTLISTENER_API_TOKEN);
  // Production/shared environments must coordinate even anonymous calls;
  // "one process" is not a safe assumption under scaling or operator scripts.
  // A genuinely standalone script with no database retains local pacing.
  return !process.env.DATABASE_URL && !authenticated;
});
let blockedUntil = 0;

function requestSignal(signal?: AbortSignal): AbortSignal {
  const timeout = AbortSignal.timeout(TIMEOUT_MS);
  return signal ? AbortSignal.any([signal, timeout]) : timeout;
}

function retryAfterMs(response: Response): number {
  const raw = response.headers.get("retry-after");
  if (!raw) return 60_500;
  const seconds = Number(raw);
  if (Number.isFinite(seconds)) return Math.max(0, seconds * 1_000);
  const at = Date.parse(raw);
  return Number.isFinite(at) ? Math.max(0, at - Date.now()) : 60_500;
}

async function waitForProviderCooldown(signal?: AbortSignal): Promise<void> {
  const wait = Math.max(0, blockedUntil - Date.now());
  if (wait <= 0) return;
  // Their ceiling, not ours, so the wait comes from their Retry-After rather
  // than from a window we control. Say how long either way: the reader's next
  // move is the same question — wait for it, or come back later.
  if (wait > MAX_QUEUE_WAIT_MS) {
    throw new Error(`CourtListener asked us to wait ${humanWait(wait)} before retrying; the search is incomplete.`);
  }
  await waitWithAbort(wait, signal);
}

async function courtListenerFetch(url: string, init: RequestInit = {}, signal?: AbortSignal): Promise<Response> {
  await waitForProviderCooldown(signal);
  await limiter.reserve(signal);
  let response = await fetch(url, { ...init, signal: requestSignal(signal) });
  if (response.status !== 429) return response;

  const wait = retryAfterMs(response);
  blockedUntil = Math.max(blockedUntil, Date.now() + wait);
  if (wait > MAX_QUEUE_WAIT_MS) return response;
  await waitForProviderCooldown(signal);
  await limiter.reserve(signal);
  response = await fetch(url, { ...init, signal: requestSignal(signal) });
  return response;
}

function headers(): HeadersInit {
  // A configured token is the deployment's source of truth. Every caller uses
  // this helper, so search, opinion resolution and citation lookup cannot drift
  // into different anonymous/authenticated modes.
  const token = process.env.COURTLISTENER_API_TOKEN;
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
  court_id?: string;
  dateFiled?: string;
  absolute_url?: string;
  /** ALWAYS null on v4 search results. The text is on the nested opinions. */
  snippet?: string;
  opinions?: Array<{
    id?: number;
    snippet?: string;
    type?: string;
    download_url?: string | null;
  }>;
  /** "Published" / "Unpublished" — whether it can be cited as precedent. */
  status?: string;
  docketNumber?: string;
  /** How many later opinions cite this one. Present as a number, 0 included. */
  citeCount?: number;
  judge?: string;
};

type OpinionPayload = Partial<Record<
  "plain_text" | "html_with_citations" | "html" | "html_lawbox" |
  "html_columbia" | "html_anon_2020" | "xml_harvard" | "xml_scan",
  string
>>;

/** Pure extraction kept public for deterministic provider-contract checks. */
export function extractOpinionText(opinion: OpinionPayload): string {
  const candidates = [
    opinion.plain_text,
    opinion.html_with_citations,
    opinion.html,
    opinion.html_lawbox,
    opinion.html_columbia,
    opinion.html_anon_2020,
    opinion.xml_harvard,
    opinion.xml_scan,
  ].map((value) => stripHtml(value ?? "")).filter(Boolean);
  return candidates.sort((a, b) => b.length - a.length)[0] ?? "";
}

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

export async function searchUsCaseLaw(query: string, limit = 8, signal?: AbortSignal): Promise<LegalSource[]> {
  const url = `${BASE}/search/?type=o&order_by=score%20desc&q=${encodeURIComponent(query)}`;
  const res = await courtListenerFetch(url, {
    headers: headers(),
  }, signal);
  if (!res.ok) throw new Error(`CourtListener search HTTP ${res.status}`);
  const data = (await res.json()) as { results?: SearchResult[] };
  const results = data.results ?? [];

  return results.slice(0, limit).map((r, i) => {
    const opinion = r.opinions?.find((candidate) => candidate.id) ?? r.opinions?.[0];
    const snippetOpinion = r.opinions?.find((candidate) => candidate.snippet);
    const snippet = stripHtml(snippetOpinion?.snippet || r.snippet || "").slice(0, 700);
    return ({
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
    excerpt: snippet,
    meta: opinionNotes(r),
    citedBy: typeof r.citeCount === "number" ? r.citeCount : undefined,
    precedentialStatus: r.status?.trim().toLowerCase() || undefined,
    providerDocumentId: opinion?.id ? String(opinion.id) : undefined,
    providerClusterId: r.cluster_id ? String(r.cluster_id) : undefined,
    providerCourtId: r.court_id,
    textCompleteness: snippet ? "snippet" : "metadata-only",
  });
  });
}

/** Exact-name discovery for load-bearing cases; still metadata until deepened. */
export async function fetchUsCaseByName(caseName: string, signal?: AbortSignal): Promise<LegalSource | null> {
  const escaped = caseName.replace(/"/g, "").trim();
  if (!escaped) return null;
  const terms = escaped.replace(/[^A-Za-z0-9]+/g, " ").trim();
  const results = await searchUsCaseLaw(`caseName:(${terms})`, 10, signal);
  const tokens = (value: string) => value.toLowerCase().match(/[a-z0-9]+/g) ?? [];
  const ignored = new Set(["v", "vs", "ltd", "inc", "llc", "company", "the"]);
  const wanted = tokens(escaped).filter((token) => !ignored.has(token));
  const matches = results.filter((source) => {
    const actual = new Set(tokens(source.title));
    return wanted.every((token) => actual.has(token));
  });
  return matches.sort((a, b) =>
    Number(Boolean(b.citation)) - Number(Boolean(a.citation)) ||
    (b.citedBy ?? 0) - (a.citedBy ?? 0),
  )[0] ?? null;
}

/**
 * The full text of an opinion — up to a few hundred thousand characters.
 * CourtListener imports come from several pipelines, each of which populates a
 * different text field. Try every documented representation and keep the
 * longest populated one; an early short field can be a syllabus or fragment.
 */
export async function fetchOpinionText(
  clusterId: string,
  signal?: AbortSignal,
  opinionId?: string,
): Promise<string> {
  const id = clusterId.replace(/^cl-/, "");
  if (!/^\d+$/.test(id)) return "";
  const preciseOpinionId = opinionId && /^\d+$/.test(opinionId) ? opinionId : undefined;
  const res = await courtListenerFetch(
    preciseOpinionId ? `${BASE}/opinions/${preciseOpinionId}/` : `${BASE}/opinions/?cluster=${id}`,
    {
    headers: headers(),
    },
    signal,
  );
  if (!res.ok) throw new Error(`CourtListener opinions HTTP ${res.status}`);
  const payload = (await res.json()) as OpinionPayload & { results?: OpinionPayload[] };
  const opinions = preciseOpinionId ? [payload] : payload.results ?? [];
  for (const opinion of opinions) {
    const text = extractOpinionText(opinion);
    if (text) return text;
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

export async function lookupCitationsInText(text: string, signal?: AbortSignal): Promise<CitationCheck[]> {
  const res = await courtListenerFetch(`${BASE}/citation-lookup/`, {
    method: "POST",
    headers: headers(),
    body: JSON.stringify({ text: text.slice(0, 5_000) }),
  }, signal);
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
  return token
    ? { connected: true, detail: "Authenticated — search + citation validation" }
    : {
        connected: false,
        detail: "Search metadata works, but authenticated opinion and citation access is not configured",
      };
}
