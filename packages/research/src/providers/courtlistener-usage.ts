// CourtListener's own view of what this account has spent.
//
// WHY THIS EXISTS. The engine paces itself from provider_rate_reservations —
// every request this deployment makes, counted locally. That is the right way
// to stay under a ceiling you are the only one approaching, and it is blind to
// everyone else holding the same token. Measured 27 August 2026: the local
// table recorded 126 requests for the day while CourtListener recorded 300 of
// 300 and refused the next call. The other ~174 came from the worker and from
// production, sharing one account. The engine had no way to know, so it kept
// promising a lawyer capacity another container had already spent.
//
// This endpoint is deliberately outside every limit it reports — Free Law
// Project's own words: "checking your usage never consumes the quota you are
// checking" — so it answers even when the account is fully throttled, which is
// exactly when the answer matters most. It carries its own separate throttle
// (10/min, 120/hour), which is why the result is cached briefly rather than
// fetched per request.

const USAGE_URL = "https://www.courtlistener.com/api/rest/v4/api-usage/";
const CACHE_MS = 60_000;

export type CourtListenerUsageWindow = {
  scope: string;
  rate: string;
  used: number;
  limit: number;
  remaining: number;
  blocked: boolean;
};

export type CourtListenerUsage = {
  membershipLevel: string | null;
  membershipActive: boolean;
  /** The account-wide windows, as CourtListener sees them. */
  windows: CourtListenerUsageWindow[];
  observedAtUtc: string;
};

let cached: { at: number; value: CourtListenerUsage } | null = null;

/**
 * The account's real remaining allowance, or undefined when it cannot be read.
 *
 * Fails open: no token, a network error, a shape we do not recognise — all
 * return undefined so the caller keeps using its local estimate. This is a
 * better source of truth, not a required one.
 */
export async function courtListenerAccountUsage(
  signal?: AbortSignal,
): Promise<CourtListenerUsage | undefined> {
  const token = process.env.COURTLISTENER_API_TOKEN;
  if (!token) return undefined;
  if (cached && Date.now() - cached.at < CACHE_MS) return cached.value;
  try {
    const response = await fetch(USAGE_URL, {
      headers: { Authorization: `Token ${token}` },
      signal,
    });
    if (!response.ok) return undefined;
    const payload = (await response.json()) as {
      membership?: { level?: unknown; is_active?: unknown };
      current_usage?: Array<Record<string, unknown>>;
    };
    const windows = (payload.current_usage ?? [])
      .map((entry) => ({
        scope: String(entry.scope ?? ""),
        rate: String(entry.rate ?? ""),
        used: Number(entry.used ?? 0),
        limit: Number(entry.limit ?? 0),
        remaining: Number(entry.remaining ?? 0),
        blocked: entry.blocked === true,
      }))
      // Only the windows that govern research traffic. `api_usage` meters this
      // endpoint itself, and citations/fetch are separate allowances.
      .filter((window) => window.scope === "user" && Number.isFinite(window.limit) && window.limit > 0);
    if (windows.length === 0) return undefined;
    const value: CourtListenerUsage = {
      membershipLevel: typeof payload.membership?.level === "string" ? payload.membership.level : null,
      membershipActive: payload.membership?.is_active === true,
      windows,
      observedAtUtc: new Date().toISOString(),
    };
    cached = { at: Date.now(), value };
    return value;
  } catch {
    return undefined;
  }
}

/** Smallest remaining allowance across the account's windows. */
export function accountRemaining(usage: CourtListenerUsage | undefined): number | undefined {
  if (!usage || usage.windows.length === 0) return undefined;
  return Math.min(...usage.windows.map((window) => Math.max(0, window.remaining)));
}

/** Test hook: drop the short cache so a fresh reading is taken. */
export function resetCourtListenerUsageCache(): void {
  cached = null;
}
