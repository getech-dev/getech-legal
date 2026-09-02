import { database } from '@getech/database'
import { legalModuleUnavailable } from '@/app/api/_lib/modules'
import { requireApiSession } from '@/lib/auth/session'
import {
  buildResearchCapacity,
  COURTLISTENER_ESTIMATED_FULL_RUN_REQUESTS,
} from '@/lib/research/capacity'
import { COURTLISTENER_DEFAULT_LIMITS } from '@getech/research/courtlistener-capacity'
import { courtListenerAccountUsage } from '@getech/research/providers/courtlistener-usage'

export const dynamic = 'force-dynamic'

function positiveLimit(value: string | undefined, fallback: number): number {
  const parsed = Number(value)
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : fallback
}

export async function GET(): Promise<Response> {
  const unavailable = legalModuleUnavailable()
  if (unavailable) return unavailable

  const session = process.env.PILOT_AUTH_ENABLED === 'true' ? await requireApiSession() : null
  if (session instanceof Response) return session
  if (session && !session.legalEnabled) {
    return Response.json({ error: 'Legal is not enabled.' }, { status: 403 })
  }

  try {
    const [clockAndReservations, cooldown, usage] = await Promise.all([
    database().query(
      `select (extract(epoch from now()) * 1000)::bigint as now_ms,
              coalesce(array_agg((extract(epoch from started_at) * 1000)::bigint order by started_at)
                filter (where started_at is not null), '{}'::bigint[]) as starts_ms
         from provider_rate_reservations
        where provider = $1
          and started_at > now() - interval '24 hours 1 second'`,
      ['courtlistener'],
    ),
    database().query(
      `select (extract(epoch from reset_at) * 1000)::bigint as reset_at_ms, detail
         from provider_rate_limit_metadata
        where provider = $1 and reset_at > now()
        limit 1`,
      ['courtlistener'],
    ),
    session
      ? database().query(
          `select coalesce(research_runs, 0)::int as used
             from pilot_usage_daily
            where workspace_id = $1 and usage_date = current_date`,
          [session.workspaceId],
        )
      : Promise.resolve({ rows: [] }),
  ])

    const row = clockAndReservations.rows[0]
    const nowMs = Number(row.now_ms)
    const startsMs = (row.starts_ms as Array<string | number>).map(Number)
    const cooldownRow = cooldown.rows[0]
    // What this deployment reserved locally is only part of the account's spend:
    // the worker and production hold the same token. Measured 27 August 2026,
    // the local table showed 126 requests for the day while CourtListener showed
    // 300 of 300 and refused the next call. Ask CourtListener directly — that
    // endpoint sits outside every limit it reports, so it answers even when the
    // account is throttled — and express its remaining allowance as a limit the
    // existing window machinery can work with: what we spent here, plus what the
    // account actually has left. Falls back to the configured ceiling when the
    // reading is unavailable.
    const account = await courtListenerAccountUsage().catch(() => undefined)
    // Passed through as CourtListener reported it — used, limit and remaining
    // together. An earlier version folded them into a single synthetic limit
    // (local used + account remaining) and the screen then rendered "15/15 in 1
    // hour" while the account sat at 60 of 75: the right numerator under the
    // wrong denominator, which reads as full capacity at 80% spent.
    const accountWindows = account?.windows
      .map((window) => ({
        unit: window.rate.endsWith('/hour') ? 'hour' as const : window.rate.endsWith('/day') ? 'day' as const : null,
        used: window.used,
        limit: window.limit,
        remaining: window.remaining,
      }))
      .filter((window): window is { unit: 'hour' | 'day'; used: number; limit: number; remaining: number } =>
        window.unit !== null && Number.isFinite(window.limit) && window.limit > 0)
    const capacity = buildResearchCapacity({
      nowMs,
      startsMs,
      account: account && accountWindows && accountWindows.length > 0
        ? {
            windows: accountWindows,
            membership: { level: account.membershipLevel, active: account.membershipActive },
            observedAtUtc: account.observedAtUtc,
          }
        : null,
      hourLimit: positiveLimit(process.env.COURTLISTENER_REQUESTS_PER_HOUR, COURTLISTENER_DEFAULT_LIMITS.hour),
      dayLimit: positiveLimit(process.env.COURTLISTENER_REQUESTS_PER_DAY, COURTLISTENER_DEFAULT_LIMITS.day),
      estimatedFullRunRequests: COURTLISTENER_ESTIMATED_FULL_RUN_REQUESTS,
      cooldown: cooldownRow
        ? { resetAtMs: Number(cooldownRow.reset_at_ms), detail: String(cooldownRow.detail) }
        : null,
      workspace: session
        ? {
            usedToday: Number(usage.rows[0]?.used ?? 0),
            dailyLimit: session.dailyResearchLimit,
            trialEndsAt: session.trialEndsAt,
          }
        : null,
    })

    return Response.json(capacity, {
      headers: { 'Cache-Control': 'private, no-store' },
    })
  } catch {
    return Response.json(
      { error: 'Live research capacity is temporarily unavailable.' },
      { status: 503, headers: { 'Cache-Control': 'private, no-store', 'Retry-After': '60' } },
    )
  }
}
