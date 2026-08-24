import { database } from "@getech/database";
import type { CourtListenerRateLimitObservation } from "./courtlistener";
import type { RollingWindow } from "./rate-limit";

export type ProviderRateLimitMetadata = {
  provider: "courtlistener";
  observedAtUtc: string;
  local: {
    windows: Array<{ label: string; limit: number; used: number; available: number; nextEligibleAtUtc: string | null }>;
    nextEligibleAtUtc: string | null;
  };
  providerCooldown: Pick<CourtListenerRateLimitObservation, "status" | "observedAtUtc" | "headers" | "resetAtUtc" | "waitSeconds" | "remainingSeconds" | "detail"> | null;
  resumeAtUtc: string | null;
  resumeReason: "local-window" | "provider-cooldown" | null;
};

/** Merge a durable provider receipt into a process-local cooldown clock. */
export function mergePersistedCourtListenerCooldown(
  blockedUntilMs: number,
  metadata: ProviderRateLimitMetadata | undefined,
): number {
  const resetAt = metadata?.providerCooldown?.resetAtUtc;
  if (!resetAt) return blockedUntilMs;
  const resetAtMs = Date.parse(resetAt);
  return Number.isFinite(resetAtMs) ? Math.max(blockedUntilMs, resetAtMs) : blockedUntilMs;
}

export function deriveCourtListenerRateLimitMetadata(
  nowMs: number,
  starts: readonly number[],
  windows: readonly RollingWindow[],
  providerCooldown: ProviderRateLimitMetadata["providerCooldown"],
): ProviderRateLimitMetadata {
  const localWindows = windows.map((window) => {
    const inside = starts.filter((started) => started > nowMs - window.windowMs);
    const next = inside.length >= window.max ? inside[inside.length - window.max] + window.windowMs : null;
    return { label: window.label ?? "window", limit: window.max, used: inside.length, available: Math.max(0, window.max - inside.length), nextEligibleAtUtc: next ? new Date(next).toISOString() : null };
  });
  const localNext = localWindows.reduce<string | null>((latest, window) => !window.nextEligibleAtUtc || (latest && latest >= window.nextEligibleAtUtc) ? latest : window.nextEligibleAtUtc, null);
  const providerNext = providerCooldown?.resetAtUtc ?? null;
  const resumeAtUtc = !localNext ? providerNext : !providerNext ? localNext : localNext >= providerNext ? localNext : providerNext;
  const resumeReason = resumeAtUtc === null
    ? null
    : resumeAtUtc === providerNext
      ? "provider-cooldown"
      : "local-window";
  return { provider: "courtlistener", observedAtUtc: new Date(nowMs).toISOString(), local: { windows: localWindows, nextEligibleAtUtc: localNext }, providerCooldown, resumeAtUtc, resumeReason };
}

export async function recordCourtListenerRateLimitObservation(observation: CourtListenerRateLimitObservation): Promise<void> {
  if (!process.env.DATABASE_URL) return;
  const write = courtListenerRateLimitMetadataWrite(observation);
  await database().query(write.text, write.values);
}

/**
 * The only database write shape for a CourtListener 429 receipt.
 *
 * WHY THE CONFLICT CLAUSE IS GUARDED. CourtListener rate-limits on three
 * windows at once — per minute, per hour and per day — and a 429 does not say
 * which one tripped. All we get is a `Retry-After`, so the receipts differ by
 * orders of magnitude: a per-minute trip reads 38 seconds, a daily trip 3704.
 *
 * Requests run concurrently, so both can land within moments of each other. An
 * unconditional overwrite let the SHORTEST receipt win purely by arriving last:
 * a 38-second per-minute cooldown would replace a live 3704-second daily one.
 * The in-process clock survives that (it merges with `Math.max`), but this row
 * is the only memory that crosses processes, and each scenario runs in its own
 * `docker run --rm` container. The next container would hydrate 38 seconds,
 * resume almost immediately, and walk straight back into the daily wall —
 * defeating the guarantee `waitForProviderCooldown` exists to provide, that a
 * fresh process cannot bypass a cooldown another process already observed.
 *
 * So a stored cooldown that is still in the future is only replaced by one that
 * reaches FURTHER out. A receipt carrying no reset at all ("reset not supplied
 * by CourtListener") never displaces a live one, because an unknown cooldown is
 * not evidence that the known one has ended. The row is replaced whole or not at
 * all, so `observed_at`, `headers` and `reset_at` always describe one real 429.
 */
export function courtListenerRateLimitMetadataWrite(observation: CourtListenerRateLimitObservation): {
  text: string;
  values: [string, string, number, string, string | null, number | null, number | null, string];
} {
  return {
    text: `insert into provider_rate_limit_metadata (provider, observed_at, status, headers, reset_at, wait_seconds, remaining_seconds, detail)
     values ($1, $2::timestamptz, $3, $4::jsonb, $5::timestamptz, $6, $7, $8)
     on conflict (provider) do update set observed_at=excluded.observed_at, status=excluded.status,
       headers=excluded.headers, reset_at=excluded.reset_at, wait_seconds=excluded.wait_seconds,
       remaining_seconds=excluded.remaining_seconds, detail=excluded.detail
     where provider_rate_limit_metadata.reset_at is null
        or provider_rate_limit_metadata.reset_at <= now()
        or (excluded.reset_at is not null and excluded.reset_at > provider_rate_limit_metadata.reset_at)`,
    values: ["courtlistener", observation.observedAtUtc, observation.status, JSON.stringify(observation.headers), observation.resetAtUtc, observation.waitSeconds, observation.remainingSeconds, observation.detail],
  };
}

export async function courtListenerRateLimitMetadata(
  windows: readonly RollingWindow[],
  options: { required?: boolean } = {},
): Promise<ProviderRateLimitMetadata | undefined> {
  if (!process.env.DATABASE_URL) return undefined;
  try {
    const horizon = Math.max(...windows.map((window) => window.windowMs));
    const { rows } = await database().query(
      `select (extract(epoch from now()) * 1000)::bigint as now_ms,
              coalesce(array_agg((extract(epoch from started_at) * 1000)::bigint order by started_at), '{}'::bigint[]) as starts_ms,
              (select json_build_object('observedAtUtc', observed_at, 'status', status, 'headers', headers, 'resetAtUtc', reset_at, 'waitSeconds', wait_seconds, 'remainingSeconds', remaining_seconds, 'detail', detail)
                 from provider_rate_limit_metadata
                where provider=$1 and reset_at > now()) as cooldown
         from provider_rate_reservations
        where provider=$1 and started_at > now() - ($2::bigint * interval '1 millisecond')`,
      ["courtlistener", Math.ceil(horizon)],
    );
    const nowMs = Number(rows[0].now_ms);
    const starts = (rows[0].starts_ms as Array<string | number>).map(Number);
    const cooldown = rows[0].cooldown as ProviderRateLimitMetadata["providerCooldown"];
    return deriveCourtListenerRateLimitMetadata(nowMs, starts, windows, cooldown);
  } catch (error) {
    if (options.required) throw new Error("CourtListener cooldown metadata is unavailable; refusing provider request", { cause: error });
    return undefined;
  }
}
