// Protection for the research route.
//
// The route calls seven public repositories and, on the paid path, one 32k-token
// high-effort model request. Before this file existed it had no authentication,
// no rate limit, no concurrency ceiling and no spend cap: anyone who found the
// URL could run it in a loop, spending GE Tech's model budget and burning the
// rate limits of free government APIs that this engine depends on continuing to
// be welcome at.
//
// Three layers, deliberately ordered cheapest-first so an abusive caller is
// refused before it costs anything:
//
//   1. SHARED SECRET, when configured. Optional on purpose — mandatory auth with
//      no auth system to hand would lock out the demo this route exists for. Set
//      RESEARCH_API_TOKEN before the route is reachable by anyone you have not
//      handed the token to.
//   2. RATE LIMIT per caller, on a sliding window.
//   3. DAILY PAID-RUN CAP. The other two limit requests; this one limits money.
//      A survey is free and generously allowed; a brief is metered.
//
// HONEST LIMITATION, because it would be worse to imply otherwise. Layers 2 and 3
// hold state in memory, and on serverless each instance has its own. Under
// concurrency the effective limits are per-instance, so the real ceiling is
// (limit × instances). That makes this a guard against accidents and casual
// abuse, not against a determined attacker. The durable fix is a shared counter
// (Upstash Redis, Vercel KV) or the platform firewall — see the note in the
// research review. This is the floor, not the finished job.

import { createHash, timingSafeEqual } from "node:crypto";

const WINDOW_MS = 60_000;
/** Surveys are free to us, so the request ceiling can be generous. */
const MAX_REQUESTS_PER_WINDOW = 12;
/** Paid briefs, per caller per window. Retrieval is free; synthesis is not. */
const MAX_PAID_PER_WINDOW = 3;
/** Paid briefs across all callers per UTC day. The actual spend ceiling. */
export function paidRunCap(value: string | undefined): number {
  const parsed = Number(value ?? 60);
  return Number.isSafeInteger(parsed) && parsed > 0 ? Math.min(parsed, 10_000) : 60;
}

const MAX_PAID_PER_DAY = paidRunCap(process.env.RESEARCH_MAX_PAID_RUNS_PER_DAY);

type Window = { hits: number[]; paid: number[] };

const callers = new Map<string, Window>();
let paidToday = { day: "", count: 0 };

function equalSecret(left: string, right: string): boolean {
  const a = createHash("sha256").update(left).digest();
  const b = createHash("sha256").update(right).digest();
  return timingSafeEqual(a, b);
}

/** Discard callers with nothing in the window, so the map cannot grow forever. */
function sweepIdle(now: number): void {
  for (const [key, w] of callers) {
    if (w.hits.every((t) => now - t > WINDOW_MS) && w.paid.every((t) => now - t > WINDOW_MS)) {
      callers.delete(key);
    }
  }
}

/**
 * Who is calling.
 *
 * Behind Vercel the client address is in `x-forwarded-for`, whose FIRST entry is
 * the client and whose later entries are proxies. Taking the last entry — or the
 * whole header — would bucket every caller together and make the limiter useless.
 * Spoofable in principle; this is abuse control, not authentication.
 */
function callerKey(req: Request): string {
  const forwarded = req.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0]!.trim();
  return req.headers.get("x-real-ip") ?? "unknown";
}

export type GuardVerdict =
  | { ok: true }
  | { ok: false; status: number; title: string; detail: string; retryAfter?: number };

/**
 * Check a request before it costs anything.
 *
 * Model capacity is reserved separately, immediately before the model call.
 * Keeping the request and paid ledgers separate prevents failed retrieval from
 * consuming the spend ceiling.
 */
export function guardResearchRequest(
  req: Request,
  options: { authenticated?: boolean } = {},
): GuardVerdict {
  const token = process.env.RESEARCH_API_TOKEN;
  if (token && !options.authenticated) {
    const presented =
      req.headers.get("x-research-token") ??
      req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ??
      "";
    // Hash both values to a fixed length before the constant-time comparison.
    if (!equalSecret(presented, token)) {
      return {
        ok: false,
        status: 401,
        title: "This research endpoint needs a token",
        detail: "The request did not present a valid research token.",
      };
    }
  }

  const now = Date.now();
  sweepIdle(now);

  const key = callerKey(req);
  const w = callers.get(key) ?? { hits: [], paid: [] };
  w.hits = w.hits.filter((t) => now - t < WINDOW_MS);
  w.paid = w.paid.filter((t) => now - t < WINDOW_MS);

  if (w.hits.length >= MAX_REQUESTS_PER_WINDOW) {
    callers.set(key, w);
    return {
      ok: false,
      status: 429,
      title: "Too many searches in a row",
      detail: `This endpoint accepts ${MAX_REQUESTS_PER_WINDOW} searches a minute. The repositories it queries are free public services, and hammering them costs everyone their goodwill.`,
      retryAfter: Math.ceil((WINDOW_MS - (now - w.hits[0]!)) / 1000),
    };
  }

  w.hits.push(now);
  callers.set(key, w);
  return { ok: true };
}

/**
 * Reserve paid capacity immediately before a model call.
 *
 * Retrieval-only, no-evidence and thin-evidence requests deliberately never
 * reach this function, so the daily spend counter measures model calls rather
 * than user intent.
 */
export function guardPaidResearch(req: Request): GuardVerdict {
  const now = Date.now();
  const key = callerKey(req);
  const w = callers.get(key) ?? { hits: [], paid: [] };
  w.paid = w.paid.filter((t) => now - t < WINDOW_MS);

  if (w.paid.length >= MAX_PAID_PER_WINDOW) {
    callers.set(key, w);
    return {
      ok: false,
      status: 429,
      title: "Too many briefs in a row",
      detail: `Writing a brief calls a model and costs money, so it is limited to ${MAX_PAID_PER_WINDOW} a minute. Searching is not limited this tightly.`,
      retryAfter: Math.ceil((WINDOW_MS - (now - w.paid[0]!)) / 1000),
    };
  }

  const today = new Date(now).toISOString().slice(0, 10);
  if (paidToday.day !== today) paidToday = { day: today, count: 0 };
  if (paidToday.count >= MAX_PAID_PER_DAY) {
    callers.set(key, w);
    return {
      ok: false,
      status: 429,
      title: "The daily brief budget is spent",
      detail: `${MAX_PAID_PER_DAY} briefs have been written today, which is the configured ceiling. Searching still works and still costs nothing.`,
    };
  }

  paidToday.count += 1;
  w.paid.push(now);
  callers.set(key, w);
  return { ok: true };
}

/** Current counters, for a health endpoint or a check. */
export function guardState(): { callers: number; paidToday: number; paidCap: number } {
  return { callers: callers.size, paidToday: paidToday.count, paidCap: MAX_PAID_PER_DAY };
}

/** Reset — for checks only, so one test's traffic cannot fail the next. */
export function resetGuard(): void {
  callers.clear();
  paidToday = { day: "", count: 0 };
}
