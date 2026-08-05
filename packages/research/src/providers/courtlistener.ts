// CourtListener (Free Law Project) — US case law search + citation validation.
// Docs: https://www.courtlistener.com/help/api/rest/
// Works unauthenticated at a lower rate limit; COURTLISTENER_API_TOKEN raises it.

import type { LegalSource, SourceNote } from "../types";
import { createRollingWindowLimiter, waitWithAbort } from "./rate-limit";

const BASE = "https://www.courtlistener.com/api/rest/v4";
const TIMEOUT_MS = 15_000;
const MAX_QUEUE_WAIT_MS = 75_000;

function positiveInteger(name: string, fallback: number): number {
  const value = Number(process.env[name]);
  return Number.isInteger(value) && value > 0 ? value : fallback;
}

const limiter = createRollingWindowLimiter([
  { max: positiveInteger("COURTLISTENER_REQUESTS_PER_MINUTE", 5), windowMs: 60_500 },
  { max: positiveInteger("COURTLISTENER_REQUESTS_PER_HOUR", 50), windowMs: 3_600_500 },
  { max: positiveInteger("COURTLISTENER_REQUESTS_PER_DAY", 125), windowMs: 86_400_500 },
], MAX_QUEUE_WAIT_MS);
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
  if (wait > MAX_QUEUE_WAIT_MS) throw new Error("CourtListener asked us to retry later; the search is incomplete.");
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

export async function searchUsCaseLaw(query: string, limit = 8, signal?: AbortSignal): Promise<LegalSource[]> {
  const url = `${BASE}/search/?type=o&order_by=score%20desc&q=${encodeURIComponent(query)}`;
  const res = await courtListenerFetch(url, {
    headers: headers(),
  }, signal);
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
export async function fetchOpinionText(clusterId: string, signal?: AbortSignal): Promise<string> {
  const id = clusterId.replace(/^cl-/, "");
  if (!/^\d+$/.test(id)) return "";
  const res = await courtListenerFetch(`${BASE}/opinions/?cluster=${id}`, {
    headers: headers(),
  }, signal);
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
