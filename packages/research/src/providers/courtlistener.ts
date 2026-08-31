// CourtListener (Free Law Project) — US case law search + citation validation.
// Docs: https://www.courtlistener.com/help/api/rest/
// Works unauthenticated at a lower rate limit; COURTLISTENER_API_TOKEN raises it.

import type { LegalSource, SourceNote } from "../types";
import { createRollingWindowLimiter, humanWait, waitWithAbort } from "./rate-limit";
import { sharedRateBudget } from "./rate-budget-store";
import { courtListenerRateLimitMetadata, mergePersistedCourtListenerCooldown, recordCourtListenerRateLimitObservation } from "./rate-limit-metadata";
import { cachedOpinionText, rememberOpinionText } from "./opinion-text-cache";
import { cachedSearch, rememberSearch } from "./search-cache";

const BASE = "https://www.courtlistener.com/api/rest/v4";
const TIMEOUT_MS = positiveInteger("COURTLISTENER_TIMEOUT_MS", 30_000);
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
const RATE_WINDOWS = [
  { max: positiveInteger("COURTLISTENER_REQUESTS_PER_MINUTE", 9), windowMs: 60_500, label: "per-minute" },
  { max: positiveInteger("COURTLISTENER_REQUESTS_PER_HOUR", 70), windowMs: 3_600_500, label: "hourly" },
  { max: positiveInteger("COURTLISTENER_REQUESTS_PER_DAY", 285), windowMs: 86_400_500, label: "daily" },
] as const;
const limiter = createRollingWindowLimiter(RATE_WINDOWS, MAX_QUEUE_WAIT_MS, () => sharedRateBudget("courtlistener"), () => {
  const authenticated = Boolean(process.env.COURTLISTENER_API_TOKEN);
  // Production/shared environments must coordinate even anonymous calls;
  // "one process" is not a safe assumption under scaling or operator scripts.
  // A genuinely standalone script with no database retains local pacing.
  return !process.env.DATABASE_URL && !authenticated;
});
let blockedUntil = 0;

export type CourtListenerRateLimitObservation = {
  status: 429;
  observedAtUtc: string;
  headers: Partial<Record<"Retry-After" | "X-RateLimit-Limit" | "X-RateLimit-Remaining" | "X-RateLimit-Reset", string>>;
  resetAtUtc: string | null;
  waitSeconds: number | null;
  remainingSeconds: number | null;
  detail: string;
};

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

function firstHeader(headers: Headers, names: readonly string[]): string | null {
  for (const name of names) {
    const value = headers.get(name)?.trim();
    if (value) return value;
  }
  return null;
}

function parsedResetAt(raw: string | null, observedAtMs: number, standardDelta: boolean): number | null {
  if (!raw) return null;
  const numeric = Number(raw);
  if (Number.isFinite(numeric) && numeric >= 0) {
    if (standardDelta && numeric < 1_000_000_000) return observedAtMs + numeric * 1_000;
    if (numeric >= 1_000_000_000_000) return numeric;
    if (numeric >= 1_000_000_000) return numeric * 1_000;
  }
  const date = Date.parse(raw);
  return Number.isFinite(date) ? date : null;
}

/** Safe, serialisable 429 evidence. No response body or non-rate-limit header enters it. */
export function observeCourtListenerRateLimit(
  response: Response,
  observedAt = new Date(),
): CourtListenerRateLimitObservation {
  const observedAtMs = observedAt.getTime();
  const retryAfter = firstHeader(response.headers, ["retry-after"]);
  const limit = firstHeader(response.headers, ["x-ratelimit-limit", "ratelimit-limit"]);
  const remaining = firstHeader(response.headers, ["x-ratelimit-remaining", "ratelimit-remaining"]);
  const xReset = firstHeader(response.headers, ["x-ratelimit-reset"]);
  const standardReset = firstHeader(response.headers, ["ratelimit-reset"]);
  const reset = xReset ?? standardReset;
  const retryMs = retryAfter
    ? (() => {
        const seconds = Number(retryAfter);
        if (Number.isFinite(seconds)) return Math.max(0, seconds * 1_000);
        const date = Date.parse(retryAfter);
        return Number.isFinite(date) ? Math.max(0, date - observedAtMs) : null;
      })()
    : null;
  const explicitResetAt = parsedResetAt(reset, observedAtMs, !xReset && Boolean(standardReset));
  const resetAtMs = explicitResetAt ?? (retryMs !== null ? observedAtMs + retryMs : null);
  const headers: CourtListenerRateLimitObservation["headers"] = {};
  if (retryAfter) headers["Retry-After"] = retryAfter;
  if (limit) headers["X-RateLimit-Limit"] = limit;
  if (remaining) headers["X-RateLimit-Remaining"] = remaining;
  if (reset) headers["X-RateLimit-Reset"] = reset;
  return {
    status: 429,
    observedAtUtc: observedAt.toISOString(),
    headers,
    resetAtUtc: resetAtMs === null ? null : new Date(resetAtMs).toISOString(),
    waitSeconds: retryMs === null ? null : Math.ceil(retryMs / 1_000),
    remainingSeconds: resetAtMs === null ? null : Math.max(0, Math.ceil((resetAtMs - observedAtMs) / 1_000)),
    detail: resetAtMs === null ? "reset not supplied by CourtListener" : "CourtListener supplied cooldown/reset metadata",
  };
}

function rateLimitError(observation: CourtListenerRateLimitObservation): Error {
  return new Error(`CourtListener HTTP 429 — ${JSON.stringify(observation)}`);
}

/** Preserve the complete allowlisted 429 receipt while bounding ordinary errors. */
export function courtListenerErrorDetail(error: unknown, fallbackLimit = 140): string {
  const message = error instanceof Error ? error.message : String(error);
  if (!message.startsWith("CourtListener HTTP 429")) return message.slice(0, fallbackLimit);

  const jsonStart = message.indexOf("{");
  if (jsonStart < 0) return "CourtListener HTTP 429 — reset not supplied by CourtListener";
  try {
    const raw = JSON.parse(message.slice(jsonStart)) as Partial<CourtListenerRateLimitObservation>;
    const allowedHeaders: CourtListenerRateLimitObservation["headers"] = {};
    for (const name of ["Retry-After", "X-RateLimit-Limit", "X-RateLimit-Remaining", "X-RateLimit-Reset"] as const) {
      const value = raw.headers?.[name];
      if (typeof value === "string") allowedHeaders[name] = value;
    }
    const safe: CourtListenerRateLimitObservation = {
      status: 429,
      observedAtUtc: typeof raw.observedAtUtc === "string" ? raw.observedAtUtc : new Date().toISOString(),
      headers: allowedHeaders,
      resetAtUtc: typeof raw.resetAtUtc === "string" ? raw.resetAtUtc : null,
      waitSeconds: typeof raw.waitSeconds === "number" ? raw.waitSeconds : null,
      remainingSeconds: typeof raw.remainingSeconds === "number" ? raw.remainingSeconds : null,
      detail: raw.resetAtUtc == null
        ? "reset not supplied by CourtListener"
        : "CourtListener supplied cooldown/reset metadata",
    };
    return `CourtListener HTTP 429 — ${JSON.stringify(safe)}`;
  } catch {
    return "CourtListener HTTP 429 — reset not supplied by CourtListener";
  }
}

async function hydrateProviderCooldown(): Promise<void> {
  // Authenticated/shared traffic must fail closed when its durable cooldown
  // state cannot be read. Otherwise a schema or partial-database failure could
  // recreate the cross-process bypass this guard exists to prevent.
  const metadata = await courtListenerRateLimitMetadata(RATE_WINDOWS, { required: Boolean(process.env.DATABASE_URL) });
  blockedUntil = mergePersistedCourtListenerCooldown(blockedUntil, metadata);
}

async function waitForProviderCooldown(signal?: AbortSignal): Promise<void> {
  // A CourtListener account is shared across containers and workers. Hydrate
  // the persisted provider receipt before every request so a fresh process
  // cannot bypass a cooldown observed by another process.
  await hydrateProviderCooldown();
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

/**
 * Cap on CONCURRENT CourtListener connections, distinct from the rate limiter.
 *
 * MEASURED ROOT CAUSE. Per-issue retrieval fires all of an issue's phrasings at
 * once (`Promise.allSettled(map)`), and a five-issue matter opens a burst of
 * cold connections to CourtListener. Node's undici-based fetch has a connect
 * timeout separate from our request timeout, and under the burst two of every
 * five connections failed to establish in time — "timeout exceeded when trying
 * to connect" — marking the sweep partial and vetoing the whole memo. The rate
 * limiter paces by request COUNT per window; it does nothing about how many
 * connections open at the same instant. This semaphore does: at most N in
 * flight, so connections open a few at a time and warm the pool instead of
 * stampeding it. A bounded retry alone could not fix this because every retry
 * re-entered the same congestion.
 */
const MAX_CONCURRENT = Math.max(1, positiveInteger("COURTLISTENER_MAX_CONCURRENT", 2));
let inFlight = 0;
const waiters: Array<() => void> = [];

async function acquireSlot(signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
  if (inFlight < MAX_CONCURRENT) {
    inFlight += 1;
    return;
  }
  await new Promise<void>((resolve, reject) => {
    const release = (): void => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    };
    const onAbort = (): void => {
      const index = waiters.indexOf(release);
      if (index >= 0) waiters.splice(index, 1);
      reject(new DOMException("Aborted", "AbortError"));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
    waiters.push(release);
  });
  inFlight += 1;
}

function releaseSlot(): void {
  inFlight -= 1;
  const next = waiters.shift();
  if (next) next();
}

/** Run one CourtListener request under the concurrency cap. */
async function withConcurrencyLimit<T>(signal: AbortSignal | undefined, run: () => Promise<T>): Promise<T> {
  await acquireSlot(signal);
  try {
    return await run();
  } finally {
    releaseSlot();
  }
}

/** Connection/read timeouts and transient network errors, distinguished from a caller-initiated abort. */
function isTransientNetworkError(error: unknown, callerSignal?: AbortSignal): boolean {
  if (callerSignal?.aborted) return false; // the caller cancelled — do not retry
  if (!(error instanceof Error)) return false;
  // fetch throws an AbortError when OUR per-request timeout fires, and a
  // TypeError ("fetch failed") on connection reset / DNS / refused. Both mean
  // the request never landed a response, so a bounded retry is safe and is not
  // provider abuse — unlike a 429, which has its own cooldown path below.
  return error.name === "AbortError" || error.name === "TimeoutError" || error instanceof TypeError;
}

/**
 * One reserve-and-fetch, retried on a transient timeout/network error.
 *
 * Measured cause: per-issue retrieval makes several CourtListener calls per
 * sub-issue, and an intermittent connect timeout on any one of them marked the
 * sweep failed → the whole memo vetoed as provider-failed. A connect timeout is
 * exactly the transient the caller should absorb; a bounded retry turns a blip
 * into a slight delay instead of a withheld answer.
 */
async function reserveAndFetch(url: string, init: RequestInit, signal: AbortSignal | undefined, attempts = 3): Promise<Response> {
  let lastError: unknown;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    await waitForProviderCooldown(signal);
    await limiter.reserve(signal);
    try {
      // The concurrency cap wraps only the connection itself, so the rate-limit
      // wait above never counts against an in-flight slot.
      return await withConcurrencyLimit(signal, () => fetch(url, { ...init, signal: requestSignal(signal) }));
    } catch (error) {
      lastError = error;
      if (!isTransientNetworkError(error, signal) || attempt === attempts - 1) throw error;
      // Backoff scaled so a congested burst genuinely clears before retrying,
      // rather than re-entering the same contention within a few hundred ms.
      await waitWithAbort(1_000 * (attempt + 1), signal);
    }
  }
  throw lastError;
}

async function courtListenerFetch(url: string, init: RequestInit = {}, signal?: AbortSignal): Promise<Response> {
  let response = await reserveAndFetch(url, init, signal);
  if (response.status !== 429) return response;

  let observation = observeCourtListenerRateLimit(response);
  await recordCourtListenerRateLimitObservation(observation).catch(() => undefined);
  const wait = retryAfterMs(response);
  blockedUntil = Math.max(blockedUntil, Date.now() + wait);
  if (wait > MAX_QUEUE_WAIT_MS) throw rateLimitError(observation);
  response = await reserveAndFetch(url, init, signal);
  if (response.status === 429) {
    observation = observeCourtListenerRateLimit(response);
    await recordCourtListenerRateLimitObservation(observation).catch(() => undefined);
    blockedUntil = Math.max(blockedUntil, Date.now() + retryAfterMs(response));
    throw rateLimitError(observation);
  }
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

function citationLookupRequest(text: string): RequestInit {
  const requestHeaders = new Headers(headers());
  requestHeaders.set("Content-Type", "application/x-www-form-urlencoded");
  return {
    method: "POST",
    headers: requestHeaders,
    body: new URLSearchParams({ text: text.slice(0, 64_000) }).toString(),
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

type CitationLookupCluster = {
  id?: number;
  case_name?: string;
  case_name_full?: string;
  absolute_url?: string;
  date_filed?: string;
  citation_count?: number;
  precedential_status?: string;
  /** Declared by the repository when it has one; preferred over any inference. */
  court?: string;
  citations?: Array<{ volume?: number | string; reporter?: string; page?: number | string }>;
  sub_opinions?: string[];
};

function clusterCitationStrings(cluster: CitationLookupCluster): string[] {
  return (cluster.citations ?? []).map((citation) =>
    [citation.volume, citation.reporter, citation.page].filter((part) => part !== undefined && String(part).trim()).join(" "),
  ).filter(Boolean);
}

const REVIEWED_US_REPORTER_PINS: Record<string, LegalSource> = {
  // CourtListener's cluster is complete (75,497 characters measured
  // 2026-08-11) but its citation index does not map 573 U.S. 373 and its
  // search caption is malformed as "Riley v. Cal. United States".
  "573us373": {
    id: "cl-2680439",
    provider: "courtlistener",
    jurisdiction: "us",
    type: "case",
    title: "Riley v. California",
    citation: "573 U.S. 373",
    parallelCitations: ["573 U.S. 373", "134 S. Ct. 2473", "189 L. Ed. 2d 430"],
    court: "Supreme Court of the United States",
    date: "2014-06-25",
    url: "https://www.courtlistener.com/opinion/2680439/riley-v-cal-united-states/",
    excerpt: "",
    providerDocumentId: "2680439",
    providerClusterId: "2680439",
    textCompleteness: "metadata-only",
  },
  // Complete 38,299-character opinion measured 2026-08-11. The relevance
  // search otherwise prefers later same-caption orders.
  "384us436": {
    id: "cl-107252",
    provider: "courtlistener",
    jurisdiction: "us",
    type: "case",
    title: "Miranda v. Arizona",
    citation: "384 U.S. 436",
    parallelCitations: ["384 U.S. 436", "86 S. Ct. 1602", "16 L. Ed. 2d 694"],
    court: "Supreme Court of the United States",
    date: "1966-06-13",
    url: "https://www.courtlistener.com/opinion/107252/miranda-v-arizona/",
    excerpt: "",
    providerDocumentId: "9423235",
    providerClusterId: "107252",
    textCompleteness: "metadata-only",
  },
  // Complete 17,777-character opinion measured 2026-08-11. A caption-only
  // search is dominated by the 2020 Davis case and later same-name orders.
  "512us452": {
    id: "cl-117863",
    provider: "courtlistener",
    jurisdiction: "us",
    type: "case",
    title: "Davis v. United States",
    citation: "512 U.S. 452",
    parallelCitations: ["512 U.S. 452", "114 S. Ct. 2350", "129 L. Ed. 2d 362"],
    court: "Supreme Court of the United States",
    date: "1994-06-24",
    url: "https://www.courtlistener.com/opinion/117863/davis-v-united-states/",
    excerpt: "",
    providerDocumentId: "9433017",
    providerClusterId: "117863",
    textCompleteness: "metadata-only",
  },
};

/** Exact reporter lookup avoids relevance-ranked case-name homonyms. */
async function fetchUsCaseByReporter(
  reporter: string,
  wantedName: string,
  expectedCitation: string,
  signal?: AbortSignal,
): Promise<LegalSource | null> {
  const pin = REVIEWED_US_REPORTER_PINS[reporter.toLowerCase().replace(/[^a-z0-9]+/g, "")];
  if (pin) return { ...pin, parallelCitations: [...(pin.parallelCitations ?? [])] };
  const res = await courtListenerFetch(`${BASE}/citation-lookup/`, {
    ...citationLookupRequest(reporter),
  }, signal);
  if (!res.ok) throw new Error(`CourtListener citation-lookup HTTP ${res.status}`);
  const entries = (await res.json()) as Array<{ status?: number; clusters?: CitationLookupCluster[] }>;
  const clusters = entries.flatMap((entry) => entry.status === 200 ? entry.clusters ?? [] : []);
  if (clusters.length === 0) return null;
  const cluster = clusters.find((candidate) =>
    caseNameMatches(wantedName, candidate.case_name ?? candidate.case_name_full ?? ""),
  ) ?? (clusters.length === 1 ? clusters[0] : undefined);
  if (!cluster?.id) return null;
  const citations = clusterCitationStrings(cluster);
  const opinionId = cluster.sub_opinions?.map((url) => /\/opinions\/(\d+)\/?$/.exec(url)?.[1]).find(Boolean);
  return {
    id: `cl-${cluster.id}`,
    provider: "courtlistener",
    jurisdiction: "us",
    type: "case",
    title: cluster.case_name ?? cluster.case_name_full ?? wantedName,
    citation: citations[0] ?? reporter,
    parallelCitations: citations,
    // The repository's own answer first. This lane used to skip it entirely and
    // depend on the CALLER's citation string carrying a court parenthetical, so
    // a lead written "DeSantis v. Wackenhut Corp., 793 S.W.2d 670" produced a
    // footnote reading "(1990)" with no court at all — a citation error, from a
    // field the cluster was already handing us. The type has said "preferred
    // over any inference" here the whole time; now the code agrees.
    court: cluster.court ??
      courtFromCitationParenthetical(expectedCitation) ??
      (/\bU\.?\s*S\.?\b/i.test(reporter) ? "Supreme Court of the United States" : undefined),
    date: cluster.date_filed,
    url: cluster.absolute_url ? `https://www.courtlistener.com${cluster.absolute_url}` : `https://www.courtlistener.com/opinion/${cluster.id}/`,
    excerpt: "",
    citedBy: cluster.citation_count,
    precedentialStatus: cluster.precedential_status ??
      (isReportedFederalAppellateCitation(reporter, expectedCitation) ? "published" : undefined),
    providerDocumentId: opinionId,
    providerClusterId: String(cluster.id),
    textCompleteness: "metadata-only",
  };
}

type OpinionPayload = Partial<Record<
  "plain_text" | "html_with_citations" | "html" | "html_lawbox" |
  "html_columbia" | "html_anon_2020" | "xml_harvard" | "xml_scan",
  string
>> & { type?: string };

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

function opinionTypePriority(type: string | undefined): number {
  const normalized = (type ?? "").toLowerCase();
  if (/^(?:010|015|020)|combined|unan[i]?mous|lead|majority|per.?curiam/.test(normalized)) return 0;
  if (/^025|plurality/.test(normalized)) return 1;
  if (/^03[05]|concurr/.test(normalized)) return 2;
  if (/^040|dissent/.test(normalized)) return 4;
  return 3;
}

/** Select operative opinion text even when an API cluster lists a dissent first. */
export function preferredOpinionText(opinions: readonly OpinionPayload[]): string {
  const candidates = opinions
    .map((opinion) => ({ text: extractOpinionText(opinion), priority: opinionTypePriority(opinion.type) }))
    .filter((candidate) => candidate.text.length > 0)
    .sort((a, b) => a.priority - b.priority || b.text.length - a.text.length);
  const operative = candidates.find((candidate) => candidate.priority <= 1);
  if (operative) return operative.text;
  // One untyped opinion is unambiguous. Multiple untyped/separate opinions are
  // not: fail closed instead of silently presenting the longest dissent as law.
  return candidates.length === 1 ? candidates[0].text : "";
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
  // Searches are where the account-wide allowance actually goes. This window is
  // short by design — see search-cache.ts: a search is a view of a growing
  // corpus, not an immutable document.
  const reused = await cachedSearch<LegalSource>("courtlistener", query, limit);
  if (reused) return reused;
  const url = `${BASE}/search/?type=o&order_by=score%20desc&q=${encodeURIComponent(query)}`;
  const res = await courtListenerFetch(url, {
    headers: headers(),
  }, signal);
  if (!res.ok) throw new Error(`CourtListener search HTTP ${res.status}`);
  const data = (await res.json()) as { results?: SearchResult[] };
  const results = data.results ?? [];

  const sources: LegalSource[] = results.slice(0, limit).map((r, i) => {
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
    parallelCitations: Array.isArray(r.citation) ? r.citation.filter((citation) => citation.trim().length > 0) : undefined,
    court: r.court,
    docketNumber: r.docketNumber,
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
  // Not awaited: the caller has its results, and a cache write must not delay
  // or fail a search that already succeeded.
  void rememberSearch("courtlistener", query, limit, sources).catch(() => {});
  return sources;
}

/** Later opinions that cite one precise opinion id, through the guarded egress. */
export async function searchCitingOpinions(
  opinionId: string,
  limit = 6,
  signal?: AbortSignal,
): Promise<LegalSource[]> {
  if (!/^\d+$/.test(opinionId)) return [];
  return searchUsCaseLaw(`cites:(${opinionId})`, limit, signal);
}

/**
 * Resolve the citations actually printed in a full opinion into graph nodes.
 * These are metadata until separately deepened; a citation edge cannot itself
 * evidence a proposition or assign hierarchy/treatment roles.
 */
export async function resolveCitedAuthorities(
  text: string,
  limit = 8,
  signal?: AbortSignal,
): Promise<LegalSource[]> {
  const res = await courtListenerFetch(`${BASE}/citation-lookup/`, citationLookupRequest(text.slice(0, 64_000)), signal);
  if (!res.ok) throw new Error(`CourtListener citation-lookup HTTP ${res.status}`);
  const entries = (await res.json()) as Array<{
    citation?: string;
    status?: number;
    clusters?: CitationLookupCluster[];
  }>;
  if (!Array.isArray(entries)) return [];
  const out: LegalSource[] = [];
  const seen = new Set<string>();
  for (const entry of entries) {
    if (entry.status !== 200) continue;
    for (const cluster of entry.clusters ?? []) {
      if (!cluster.id || seen.has(String(cluster.id))) continue;
      const citations = clusterCitationStrings(cluster);
      const opinionId = cluster.sub_opinions?.map((url) => /\/opinions\/(\d+)\/?$/.exec(url)?.[1]).find(Boolean);
      seen.add(String(cluster.id));
      out.push({
        id: `cl-${cluster.id}`,
        provider: "courtlistener",
        jurisdiction: "us",
        type: "case",
        title: cluster.case_name ?? cluster.case_name_full ?? "Resolved cited opinion",
        citation: citations[0] ?? entry.citation,
        parallelCitations: citations.length > 0 ? citations : undefined,
        date: cluster.date_filed,
        url: cluster.absolute_url
          ? `https://www.courtlistener.com${cluster.absolute_url}`
          : `https://www.courtlistener.com/opinion/${cluster.id}/`,
        excerpt: "",
        citedBy: cluster.citation_count,
        precedentialStatus: cluster.precedential_status,
        providerDocumentId: opinionId,
        providerClusterId: String(cluster.id),
        textCompleteness: "metadata-only",
        retrievalMode: "citation-graph",
      });
      if (out.length >= limit) return out;
    }
  }
  return out;
}

/** Exact-name discovery for load-bearing cases; still metadata until deepened. */
export async function fetchUsCaseByName(
  caseName: string,
  signal?: AbortSignal,
  expectedCitation?: string,
): Promise<LegalSource | null> {
  const escaped = caseName.replace(/"/g, "").trim();
  if (!escaped) return null;
  const terms = escaped.replace(/[^A-Za-z0-9]+/g, " ").trim();
  const reporter = expectedCitation ? reporterCitationFromText(expectedCitation) : undefined;
  const expectedDocket = expectedCitation ? docketCitationFromText(expectedCitation) : undefined;
  if (reporter) {
    const byReporter = await fetchUsCaseByReporter(reporter, escaped, expectedCitation!, signal);
    if (byReporter) return byReporter;
  }
  // CourtListener's full-text query grammar does not reliably treat a quoted
  // reporter citation as a citation-field constraint. In live certification it
  // caused the exact Riley opinion to disappear from an otherwise valid
  // case-name search. Keep discovery name-only and enforce the reporter pin on
  // returned metadata below; that preserves same-caption safety without
  // spending a second provider request on a brittle citation query.
  const results = await searchUsCaseLaw(courtListenerCaseNameQuery(terms), 10, signal);
  const matches = results.filter((source) => {
    if (!caseNameMatches(escaped, source.title)) return false;
    // A pin rejects a CONFLICT, not an absence. Measured: CourtListener holds
    // both Kolla's and Ververka with no citation recorded at all, so requiring
    // the reporter to match discarded the very opinions being resolved. Where
    // the repository records no citation there is nothing to conflict with, and
    // the exact-caption requirement above is already carrying identity.
    const recorded = source.parallelCitations?.length ? source.parallelCitations : source.citation;
    if (reporter && recorded && !reporterCitationMatches(reporter, recorded)) return false;
    if (expectedDocket && source.docketNumber && !docketNumberMatches(expectedDocket, source.docketNumber)) return false;
    return true;
  });
  return matches.sort((a, b) =>
    Number(Boolean(b.citation)) - Number(Boolean(a.citation)) ||
    (b.citedBy ?? 0) - (a.citedBy ?? 0),
  )[0] ?? null;
}

/** Reporter pins are applied to returned metadata, never embedded in search. */
/**
 * A caseName query is for RECALL. `caseNameMatches` supplies the precision.
 *
 * MEASURED FAILURE. Every token was ANDed into the field query, including the
 * procedural furniture of a caption and the fragments left by stripping
 * punctuation — `caseName:(People ex rel Garcia Brower v Kolla s)` returned zero
 * results for a real, published California Supreme Court decision, because the
 * stray `s` from `Kolla's` and the `ex rel` had to appear too. The anchor was
 * then reported as "the repository has no opinion matching that supplied case
 * name", which reads like a finding about the law and was nothing of the kind.
 *
 * Dropping caption furniture widens the candidate set only. Every candidate is
 * still held to exact-length, in-order token equality and, where available, a
 * reporter and docket pin, so same-caption safety is untouched.
 */
export function courtListenerCaseNameQuery(normalizedCaseName: string): string {
  const furniture = new Set([
    "v", "vs", "ex", "rel", "the", "of", "and", "in", "re", "et", "al",
    "inc", "llc", "ltd", "llp", "lp", "co", "corp", "company",
  ]);
  // Words the reporter may have STORED abbreviated are dropped from the query.
  // Measured: `caseName:(ververka department veterans affairs)` returned zero
  // while `caseName:(ververka)` returned the opinion, because CourtListener
  // holds the caption as "Ververka v. Dept. of Veterans Affairs" and the field
  // query requires every token to be present. Querying a word that the index
  // abbreviates guarantees nothing comes back. `caseNameMatches` still
  // canonicalises both spellings when the candidates are compared, so precision
  // is unaffected — this only stops the query from excluding the right case.
  const expandable = new Set(Object.values(NAME_ABBREVIATIONS));
  // Numerals are dropped too. The caller falls back to the full citation when a
  // case name is absent, and a stored caption contains no volume or page
  // number, so leaking `573` into a caseName query guarantees zero results.
  const tokens = (normalizedCaseName.toLowerCase().match(/[a-z0-9]+/g) ?? [])
    .filter((token) => token.length > 1 && !/^\d+$/.test(token) && !furniture.has(token) && !expandable.has(token));
  // If filtering leaves nothing distinctive, fall back rather than issue an
  // empty field query that would match the entire corpus.
  return `caseName:(${tokens.length > 0 ? tokens.slice(0, 4).join(" ") : normalizedCaseName})`;
}

/** Same-caption cases are distinct authorities; a reporter pin must match. */
export function reporterCitationMatches(expected: string, candidate?: string | readonly string[]): boolean {
  const canonical = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, "");
  const reporter = reporterCitationFromText(expected);
  const candidates = Array.isArray(candidate) ? candidate : candidate ? [candidate] : [];
  return Boolean(reporter && candidates.some((citation) => canonical(citation).includes(canonical(reporter))));
}

/**
 * Extract the reporter pin carried by a lawyer's supplied citation.
 * Enumerating reporter families prevents years and docket numbers from being
 * mistaken for pins while covering the federal and state cases this lane sees.
 */
/**
 * The reporter citation inside a longer string, used to pin exact identity.
 *
 * MEASURED GAP. `102 Cal. App. 5th 162` parsed as nothing, because the series
 * alternatives had no room for an intermediate-court designator like `App.`.
 * With no reporter parsed, the reporter-pinned lookup never ran and the pin
 * that guards against same-caption collisions was silently absent. The official
 * state reporters are exactly where reviewed state anchors live, so this hit
 * the anchors that matter most.
 */
export function reporterCitationFromText(value: string): string | undefined {
  return value.match(
    /\b\d+\s+(?:U\.?\s*S\.?|F\.?\s*(?:Supp\.?\s*)?(?:2d|3d|4th)?|S\.?\s*E\.?\s*(?:2d|3d)?|S\.?\s*W\.?\s*(?:2d|3d)?|N\.?\s*E\.?\s*(?:2d|3d)?|N\.?\s*W\.?\s*(?:2d|3d)?|A\.?\s*(?:2d|3d)?|So\.?\s*(?:2d|3d)?|P\.?\s*(?:2d|3d|4th)?|Cal\.?\s*(?:App\.?\s*)?(?:2d|3d|4th|5th)?|N\.?\s*Y\.?\s*(?:S\.?\s*)?(?:2d|3d)?|Ill\.?\s*(?:App\.?\s*)?(?:2d|3d)?|Tex\.?|Ga\.?\s*(?:App\.?\s*)?)\s+\d+\b/i,
  )?.[0];
}

/** Extract a court docket pin without confusing reporter volume/page pairs. */
export function docketCitationFromText(value: string): string | undefined {
  return value.match(/\bNo\.\s*(\d{2,4}-\d{3,8})\b/i)?.[1];
}

export function docketNumberMatches(expected: string, candidate?: string): boolean {
  const canonical = (value: string) => value.replace(/^No\.\s*/i, "").replace(/\s+/g, "").toLowerCase();
  return Boolean(candidate && canonical(expected) === canonical(candidate));
}

const FEDERAL_CIRCUIT_NAME: Record<string, string> = {
  "1st": "First", "2d": "Second", "3d": "Third", "4th": "Fourth",
  "5th": "Fifth", "6th": "Sixth", "7th": "Seventh", "8th": "Eighth",
  "9th": "Ninth", "10th": "Tenth", "11th": "Eleventh",
  dc: "D.C.", federal: "Federal",
};

/**
 * A Federal Reporter series identifies a court level, never the circuit.
 * Derive the deciding court only from an explicit citation parenthetical. An
 * absent or ambiguous parenthetical deliberately remains unknown.
 */
/**
 * State-court designators as they appear in a citation parenthetical.
 *
 * Ordered most specific first: `Tex. Crim. App.` must be tested before `Tex.`,
 * or every Court of Criminal Appeals decision is recorded as a Supreme Court of
 * Texas decision — which would hand it the wrong binding scope.
 */
const STATE_COURT_DESIGNATORS: [RegExp, string][] = [
  [/\bTex\.\s*Crim\.\s*App\./i, "Court of Criminal Appeals of Texas"],
  [/\bTex\.\s*App\./i, "Court of Appeals of Texas"],
  [/\bTex\./i, "Supreme Court of Texas"],
  [/\bGa\.\s*App\./i, "Court of Appeals of Georgia"],
  [/\bGa\./i, "Supreme Court of Georgia"],
  [/\bCal\.\s*(?:Ct\.\s*)?App\./i, "California Court of Appeal"],
  [/\bCal\./i, "Supreme Court of California"],
  [/\bFla\.\s*\d(?:st|d|rd|th)?\s*DCA\b/i, "District Court of Appeal of Florida"],
  [/\bFla\.\s*App\./i, "District Court of Appeal of Florida"],
  [/\bFla\./i, "Supreme Court of Florida"],
  [/\bN\.?Y\.?\s*App\.\s*Div\./i, "Appellate Division of the Supreme Court of New York"],
  [/\bN\.?Y\./i, "New York Court of Appeals"],
  [/\bPa\.\s*Super\./i, "Superior Court of Pennsylvania"],
  [/\bPa\./i, "Supreme Court of Pennsylvania"],
  [/\bIll\.\s*App\./i, "Appellate Court of Illinois"],
  [/\bIll\./i, "Supreme Court of Illinois"],
  [/\bMont\./i, "Supreme Court of Montana"],
  [/\bDel\.\s*Ch\./i, "Delaware Court of Chancery"],
  [/\bDel\./i, "Supreme Court of Delaware"],
];

/**
 * Official reporters that identify their issuing court by definition.
 *
 * A REGIONAL reporter — S.W., S.E., N.E., N.W., P., A., So. — carries decisions
 * from many courts across many states and identifies none of them, so none
 * appears here. Only the official series a single court publishes in does.
 */
const REPORTER_COURT: [RegExp, string][] = [
  [/^\d+\s+U\.?\s*S\.?\s+\d+/i, "Supreme Court of the United States"],
  [/^\d+\s+Ga\.\s*App\.\s+\d+/i, "Court of Appeals of Georgia"],
  [/^\d+\s+Ga\.\s+\d+/i, "Supreme Court of Georgia"],
  [/^\d+\s+Cal\.\s*App\.\s*\d*(?:st|d|rd|th)?\s+\d+/i, "California Court of Appeal"],
  [/^\d+\s+Cal\.\s*\d*(?:st|d|rd|th)?\s+\d+/i, "Supreme Court of California"],
  [/^\d+\s+N\.?\s*Y\.?\s*\d*(?:d|th)?\s+\d+/i, "New York Court of Appeals"],
  [/^\d+\s+Tex\.\s+\d+/i, "Supreme Court of Texas"],
  [/^\d+\s+Ill\.\s*App\.\s*\d*(?:d|th)?\s+\d+/i, "Appellate Court of Illinois"],
  [/^\d+\s+Ill\.\s*\d*(?:d|th)?\s+\d+/i, "Supreme Court of Illinois"],
  [/^\d+\s+Pa\.\s+\d+/i, "Supreme Court of Pennsylvania"],
  [/^\d+\s+Mont\.\s+\d+/i, "Supreme Court of Montana"],
];

/** The issuing court an official reporter series names, where one does. */
export function courtFromReporter(reporter: string): string | undefined {
  const value = reporter.trim();
  for (const [pattern, court] of REPORTER_COURT) if (pattern.test(value)) return court;
  return undefined;
}

/**
 * The deciding court a citation states, from its parenthetical or its reporter.
 *
 * MEASURED FAILURE. This understood federal circuits only, so a state citation
 * left `court` undefined — and `court` is what the authority reviewer needs to
 * decide whether a decision is controlling. Quynn v. Hulsey, 310 Ga. 473, a
 * Supreme Court of Georgia decision that resolved perfectly, arrived with no
 * court, resolved to the `unresolved` legal system, and could take no
 * controlling role. Every scenario whose controlling authority is a
 * reporter-resolved state case was blocked by this.
 */
export function courtFromCitationParenthetical(citation: string): string | undefined {
  const parentheticals = [...citation.matchAll(/\(([^()]*)\)/g)].map((match) => match[1]);
  for (const text of parentheticals) {
    const match = /\b(1st|2d|3d|4th|5th|6th|7th|8th|9th|10th|11th|D\.?\s*C\.?|Fed(?:eral)?)\s+Cir\.?\b/i.exec(text);
    if (!match) continue;
    const key = match[1].toLowerCase().replace(/[.\s]/g, "") === "dc"
      ? "dc"
      : match[1].toLowerCase().startsWith("fed")
        ? "federal"
        : match[1].toLowerCase();
    const ordinal = FEDERAL_CIRCUIT_NAME[key];
    if (ordinal) return `United States Court of Appeals for the ${ordinal} Circuit`;
  }
  for (const text of parentheticals) {
    for (const [pattern, court] of STATE_COURT_DESIGNATORS) if (pattern.test(text)) return court;
  }
  // Last: the official reporter itself. Extracted first, because the series
  // patterns are anchored to a bare citation and would not match inside a full
  // "Party v. Party, 310 Ga. 473, 850 S.E.2d 725 (2020)" string.
  const reporter = reporterCitationFromText(citation);
  return reporter ? courtFromReporter(reporter) : undefined;
}

function isReportedFederalAppellateCitation(reporter: string, citation: string): boolean {
  return /^\s*\d+\s+F\.?\s*(?:2d|3d|4th)\s+\d+\s*$/i.test(reporter) &&
    Boolean(courtFromCitationParenthetical(citation));
}

/** Reject topical homonyms such as Riley v. California Erectors for Riley v. California. */
/**
 * Reporter abbreviations canonicalised before comparison.
 *
 * MEASURED FAILURE. The matcher required exact token-for-token equality, so
 * `Ververka v. Department of Veterans Affairs` never matched CourtListener's
 * `Ververka v. Dept. of Veterans Affairs`, and the anchor came back as "the
 * repository has no opinion matching that supplied case name" — a retrieval
 * miss reported in words that read like a finding about the law. Reporters
 * abbreviate as a house style, so this hit reviewed anchors constantly.
 *
 * Only well-known reporter abbreviations are mapped, and the exact-length,
 * in-order token requirement is kept, so same-caption safety is unchanged:
 * this makes two spellings of the SAME name compare equal, and does nothing to
 * bring two different names closer together.
 */
const NAME_ABBREVIATIONS: Record<string, string> = {
  dept: "department", "dep": "department",
  comm: "commission", commn: "commission", commr: "commissioner",
  corp: "corporation", assn: "association", assoc: "association",
  bd: "board", univ: "university", ins: "insurance",
  natl: "national", intl: "international", mfg: "manufacturing",
  secy: "secretary", dist: "district", auth: "authority",
  servs: "services", svcs: "services", serv: "services",
  bros: "brothers", hosp: "hospital", "p": "people",
  st: "state", ry: "railway", rr: "railroad",
  // Corporate-name forms. These matter twice over: they let two spellings of one
  // caption compare equal, AND they keep the expanded word out of the discovery
  // query, because the reporter stores the SHORT form. Measured on dev-16 —
  // "American Integrity Insurance Co. v. Estrada" resolved to nothing because
  // the query asked for "american" against a caption holding "Am.".
  am: "american", mut: "mutual", cas: "casualty", prop: "property",
  mgmt: "management", constr: "construction", transp: "transportation",
  indus: "industries", tech: "technologies", sys: "systems",
  fin: "financial", invs: "investments", hldgs: "holdings", grp: "group",
  assocs: "associates", enters: "enterprises", mfrs: "manufacturers",
};

export function caseNameMatches(wantedName: string, candidateName: string): boolean {
  // Corporate-form noise, dropped from both sides. `co` and `corp` were missing
  // while `company` was present, so "Co." and "Company" compared unequal.
  const ignored = new Set(["v", "vs", "ltd", "inc", "llc", "llp", "lp", "plc", "co", "company", "the"]);
  const canonical = (token: string): string => NAME_ABBREVIATIONS[token] ?? token;
  const relevant = (value: string) => (value.toLowerCase().match(/[a-z0-9]+/g) ?? [])
    .map(canonical)
    .filter((token) => !ignored.has(token));
  const wanted = relevant(wantedName);
  const actual = relevant(candidateName);
  return wanted.length > 0 && wanted.length === actual.length && wanted.every((token, index) => token === actual[index]);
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
  // A published opinion does not change, and a request spent re-reading one is
  // a request not spent finding the next authority. Keyed by whichever id this
  // call would actually address, so the cache entry matches the fetch exactly.
  const cacheKey = preciseOpinionId ? `opinion:${preciseOpinionId}` : `cluster:${id}`;
  const cached = await cachedOpinionText("courtlistener", cacheKey);
  if (cached) return cached;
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
  const text = preferredOpinionText(opinions);
  // Deliberately not awaited: the caller has its text, and a slow or failed
  // cache write must not delay or fail the run that already succeeded.
  void rememberOpinionText("courtlistener", cacheKey, text).catch(() => {});
  return text;
}

// POST text → CourtListener extracts every legal citation in it and looks each
// up against its database. status 200 = matched, 404 = no such citation.
// This is the enforcement backbone for "no citation no mention" on the US side.
export type CitationCheck = {
  citation: string;
  matched: boolean;
};

export async function lookupCitationsInText(text: string, signal?: AbortSignal): Promise<CitationCheck[]> {
  const res = await courtListenerFetch(`${BASE}/citation-lookup/`, citationLookupRequest(text.slice(0, 5_000)), signal);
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
