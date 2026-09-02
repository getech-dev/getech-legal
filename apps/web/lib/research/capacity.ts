import {
  COURTLISTENER_ESTIMATED_FULL_RUN_REQUESTS,
  COURTLISTENER_WINDOW_MS,
} from '@getech/research/courtlistener-capacity'

export const RESEARCH_EVIDENCE_CHARACTER_LIMIT = 120_000
export const RESEARCH_EVIDENCE_SOURCE_LIMIT = 40
export { COURTLISTENER_ESTIMATED_FULL_RUN_REQUESTS }

export type CapacityWindow = {
  label: '1 hour' | '24 hours'
  used: number
  limit: number
  remaining: number
  nextRequestAt: string | null
}

/**
 * Where the numbers came from.
 *
 * `account` is CourtListener's own reading of the token. `local-estimate` is
 * this deployment counting its own reservations, which is blind to the worker
 * and to production holding the same token — measured 27 August 2026 as 126
 * locally against 300 of 300 at CourtListener. The two are not interchangeable
 * and the screen has to say which one it is showing.
 */
export type CapacityReading = 'account' | 'local-estimate'

export type ResearchCapacity = {
  checkedAt: string
  workspace: {
    usedToday: number
    dailyLimit: number
    /** When trial access stops, ISO-8601. Null when the workspace has no end. */
    trialEndsAt: string | null
  } | null
  courtlistener: {
    provider: 'CourtListener'
    shared: true
    reading: CapacityReading
    /** The tier that sets these ceilings, when the account reading was taken. */
    membership: { level: string | null; active: boolean } | null
    /** When CourtListener was asked. Its reading is cached ~60s, so this is not checkedAt. */
    observedAt: string | null
    estimatedFullRunRequests: number
    status: 'ready' | 'wait'
    availableForRun: number
    /**
     * Whole research runs the PROVIDER can still serve, from its live
     * account-wide remaining. The workspace's own daily limit is a separate,
     * static number; whichever is smaller is the one that actually bites, and
     * only this one moves when a background job spends the shared token.
     */
    runsAvailable: number
    readyAt: string | null
    /**
     * True when capacity is spent but this deployment's own reservations cannot
     * account for it, so no refill time can be computed. The spend belongs to
     * another holder of the token and its timing is not observable here.
     */
    readyAtUnknown: boolean
    /** readyAt was projected from local reservations against an account-wide remaining. */
    readyAtEstimated: boolean
    cooldownDetail: string | null
    windows: CapacityWindow[]
  }
}

/** CourtListener's reading of one rolling window. */
export type AccountWindow = {
  unit: 'hour' | 'day'
  used: number
  limit: number
  remaining: number
}

type CapacityInput = {
  nowMs: number
  startsMs: number[]
  /** Configured ceilings, used only when CourtListener cannot be read. */
  hourLimit: number
  dayLimit: number
  account?: {
    windows: AccountWindow[]
    membership: { level: string | null; active: boolean }
    observedAtUtc: string
  } | null
  estimatedFullRunRequests?: number
  cooldown?: { resetAtMs: number | null; detail: string } | null
  workspace?: { usedToday: number; dailyLimit: number; trialEndsAt: string | null } | null
}

/**
 * One window, reported from CourtListener when it answered and from local
 * reservations when it did not.
 *
 * PREVIOUSLY the two were mixed: `limit` was set to local-used plus
 * account-remaining, which is not a quantity that means anything. With the
 * account at 60 of 75 and nothing reserved locally it rendered "15/15 in 1
 * hour" — untouched capacity, at 80% spent. The numerator was the account's and
 * the denominator was not, so the panel argued against its own status field.
 *
 * `nextRequestAt` is only ever computed from local reservations, because only
 * their timing is observable here. When the account's spend is someone else's,
 * there is no honest refill time to give and the field stays null.
 */
function windowState(
  label: CapacityWindow['label'],
  nowMs: number,
  startsMs: number[],
  durationMs: number,
  limit: number,
  account?: AccountWindow,
): CapacityWindow {
  const active = startsMs.filter((startedAt) => nowMs - startedAt < durationMs).sort((a, b) => a - b)
  const localExhausted = active.length > 0 && active.length >= limit
  if (account) {
    return {
      label,
      used: Math.max(0, account.used),
      limit: Math.max(0, account.limit),
      remaining: Math.max(0, account.remaining),
      // Only when this deployment's own reservations fill the window can the
      // oldest of them be named as the moment a slot frees.
      nextRequestAt: account.remaining <= 0 && active.length >= account.limit
        ? new Date(active[0] + durationMs).toISOString()
        : null,
    }
  }
  const remaining = Math.max(0, limit - active.length)
  return {
    label,
    used: active.length,
    limit,
    remaining,
    nextRequestAt: remaining > 0 || !localExhausted
      ? null
      : new Date(active[0] + durationMs).toISOString(),
  }
}

/** Pure projection of the same rolling windows enforced by the shared limiter. */
export function buildResearchCapacity(input: CapacityInput): ResearchCapacity {
  const estimatedFullRunRequests = input.estimatedFullRunRequests ?? COURTLISTENER_ESTIMATED_FULL_RUN_REQUESTS
  const accountWindow = (unit: AccountWindow['unit']) =>
    input.account?.windows.find((window) => window.unit === unit)
  const windows = [
    windowState('1 hour', input.nowMs, input.startsMs, COURTLISTENER_WINDOW_MS.hour, input.hourLimit, accountWindow('hour')),
    windowState('24 hours', input.nowMs, input.startsMs, COURTLISTENER_WINDOW_MS.day, input.dayLimit, accountWindow('day')),
  ]
  const availableForRun = Math.min(...windows.map((window) => window.remaining))
  const cooldownUntil = input.cooldown?.resetAtMs && input.cooldown.resetAtMs > input.nowMs
    ? input.cooldown.resetAtMs
    : null
  const durationFor = (window: CapacityWindow) => window.label === '24 hours'
    ? COURTLISTENER_WINDOW_MS.day
    : COURTLISTENER_WINDOW_MS.hour
  const capacityTimes = windows
    .filter((window) => window.remaining < estimatedFullRunRequests)
    .map((window) => {
      const active = input.startsMs
        .filter((startedAt) => input.nowMs - startedAt < durationFor(window))
        .sort((a, b) => a - b)
      const needed = estimatedFullRunRequests - window.remaining
      return active[needed - 1] == null
        ? null
        : active[needed - 1] + durationFor(window)
    })
    .filter((value): value is number => value !== null)
  const readyAtMs = Math.max(cooldownUntil ?? 0, ...capacityTimes, 0)
  const status = availableForRun >= estimatedFullRunRequests && !cooldownUntil ? 'ready' : 'wait'
  const readyAt = status === 'wait' && readyAtMs > input.nowMs ? new Date(readyAtMs).toISOString() : null

  return {
    checkedAt: new Date(input.nowMs).toISOString(),
    workspace: input.workspace ?? null,
    courtlistener: {
      provider: 'CourtListener',
      shared: true,
      reading: input.account ? 'account' : 'local-estimate',
      membership: input.account?.membership ?? null,
      observedAt: input.account?.observedAtUtc ?? null,
      estimatedFullRunRequests,
      status,
      availableForRun,
      runsAvailable: Math.floor(availableForRun / estimatedFullRunRequests),
      readyAt,
      // Waiting, with no time to give. Saying "later" without saying why reads
      // as a missing value; it is in fact the honest answer, because the spend
      // that filled the window happened outside this deployment.
      readyAtUnknown: status === 'wait' && readyAt === null,
      // A readyAt is only ever derived from THIS deployment's reservations
      // ageing out of the window, while the remaining allowance it is measured
      // against is the whole account's. Local reservations are very nearly a
      // subset of the account's spend, so the time errs late rather than early
      // — but a reservation recorded for a request that never reached
      // CourtListener would break even that, and other holders' requests aging
      // out can free capacity sooner. So it is an estimate and says so.
      readyAtEstimated: readyAt !== null && input.account != null,
      cooldownDetail: cooldownUntil ? input.cooldown?.detail ?? null : null,
      windows,
    },
  }
}
