// Short-lived cache of provider search responses.
//
// Searches are where a run's CourtListener allowance actually goes: six sweep
// queries plus the citation graph's cites:(id) lookups, all against the
// account-wide `user` bucket. Opinion text is cached durably in 018 and never
// expires, because a published opinion does not change.
//
// A SEARCH IS NOT LIKE AN OPINION. It is a view of a corpus that grows, so this
// cache expires and does so quickly. The point is to stop paying twice while a
// lawyer refines the same matter in one sitting — not to save tomorrow's
// search, and never to let yesterday's view of the law stand behind today's
// advice. COURTLISTENER_SEARCH_CACHE_MINUTES tunes it; 0 disables it entirely.

import { createHash } from "node:crypto";
import { database } from "@getech/database";

const DEFAULT_TTL_MINUTES = 90;

function ttlMinutes(): number {
  const configured = Number(process.env.COURTLISTENER_SEARCH_CACHE_MINUTES);
  if (Number.isFinite(configured) && configured >= 0) return Math.floor(configured);
  return DEFAULT_TTL_MINUTES;
}

/**
 * One key per distinct query and result budget.
 *
 * `limit` is part of the key: a cached answer for eight results cannot satisfy
 * a request for twenty, and serving the shorter list would silently narrow the
 * evidence a memo is built from.
 */
function cacheKey(query: string, limit: number): string {
  return createHash("sha256").update(`${limit}\n${query.trim()}`).digest("hex").slice(0, 40);
}

/** A cached search response, or undefined when there is none worth using. */
export async function cachedSearch<T>(
  provider: string,
  query: string,
  limit: number,
): Promise<T[] | undefined> {
  if (ttlMinutes() === 0 || !process.env.DATABASE_URL) return undefined;
  try {
    const result = await database().query(
      `update provider_search_cache
          set hit_count = hit_count + 1
        where provider = $1 and cache_key = $2 and expires_at > now()
        returning payload`,
      [provider, cacheKey(query, limit)],
    );
    const payload = result.rows[0]?.payload;
    return Array.isArray(payload) ? (payload as T[]) : undefined;
  } catch {
    // No table, no database, no cache. Never a reason not to search.
    return undefined;
  }
}

/** Remember a search response. Empty results are not cached: a miss now may be a hit later. */
export async function rememberSearch<T>(
  provider: string,
  query: string,
  limit: number,
  results: T[],
): Promise<void> {
  const minutes = ttlMinutes();
  if (minutes === 0 || !process.env.DATABASE_URL) return;
  if (!Array.isArray(results) || results.length === 0) return;
  try {
    await database().query(
      `insert into provider_search_cache
         (provider, cache_key, query, payload, result_count, expires_at, hit_count)
       values ($1, $2, $3, $4::jsonb, $5, now() + ($6 * interval '1 minute'), 0)
       on conflict (provider, cache_key) do update
         set payload = excluded.payload,
             result_count = excluded.result_count,
             query = excluded.query,
             fetched_at = now(),
             expires_at = excluded.expires_at`,
      [provider, cacheKey(query, limit), query.slice(0, 2_000), JSON.stringify(results), results.length, minutes],
    );
  } catch {
    // The search already succeeded; a cache write must not endanger it.
  }
}
