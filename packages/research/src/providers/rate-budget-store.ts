// The Postgres side of the shared request budget. Kept apart from rate-limit.ts
// so the window arithmetic stays free of any database dependency and remains
// testable without one.
//
// See packages/database/migrations/012_provider_rate_reservations.sql.

import { database } from "@getech/database";
import type { SharedBudget } from "./rate-limit";

/**
 * A cross-process budget backed by `provider_rate_reservations`.
 *
 * Returns undefined when there is no DATABASE_URL, which is the normal state for
 * a one-off script or a test run. The caller then counts in its own process —
 * correct for a single process, and the only option available to it.
 */
export function sharedRateBudget(provider: string): SharedBudget | undefined {
  if (!process.env.DATABASE_URL) return undefined;

  return {
    async claim(horizonMs, decide) {
      const client = await database().connect();
      try {
        await client.query("BEGIN");
        // Held to COMMIT. Read, decide and record must be one indivisible step:
        // without it two processes both read "69 of 70 used" and both insert.
        // hashtext() keys the lock off the provider name, so unrelated providers
        // never block one another.
        await client.query("SELECT pg_advisory_xact_lock(hashtext($1)::bigint)", [provider]);

        // now() and the timestamps come from the same clock on purpose. The
        // callers sit on different machines, and a budget shared across
        // unsynchronised clocks is not shared.
        const { rows } = await client.query(
          `select (extract(epoch from now()) * 1000)::bigint as now_ms,
                  coalesce(
                    array_agg((extract(epoch from started_at) * 1000)::bigint order by started_at),
                    '{}'::bigint[]
                  ) as starts_ms
             from provider_rate_reservations
            where provider = $1
              and started_at > now() - ($2::bigint * interval '1 millisecond')`,
          [provider, Math.ceil(horizonMs)],
        );

        const nowMs = Number(rows[0].now_ms);
        const starts = (rows[0].starts_ms as Array<string | number>).map(Number);
        const decision = decide(nowMs, starts);

        if (decision.granted) {
          await client.query(
            "insert into provider_rate_reservations (provider, started_at) values ($1, now())",
            [provider],
          );
          // Rows outside the longest window can never affect a decision again.
          // Purged here rather than on a schedule because we already hold the
          // lock and the daily ceiling bounds how many there can be.
          await client.query(
            `delete from provider_rate_reservations
              where provider = $1
                and started_at < now() - ($2::bigint * interval '1 millisecond')`,
            [provider, Math.ceil(horizonMs)],
          );
        }

        await client.query("COMMIT");
        return decision.value;
      } catch (err) {
        await client.query("ROLLBACK").catch(() => undefined);
        throw err;
      } finally {
        client.release();
      }
    },
  };
}
