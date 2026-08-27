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

export type ResearchCapacity = {
  checkedAt: string
  workspace: { usedToday: number; dailyLimit: number } | null
  courtlistener: {
    provider: 'CourtListener'
    shared: true
    estimatedFullRunRequests: number
    status: 'ready' | 'wait'
    availableForRun: number
    readyAt: string | null
    cooldownDetail: string | null
    windows: CapacityWindow[]
  }
}

type CapacityInput = {
  nowMs: number
  startsMs: number[]
  hourLimit: number
  dayLimit: number
  estimatedFullRunRequests?: number
  cooldown?: { resetAtMs: number | null; detail: string } | null
  workspace?: { usedToday: number; dailyLimit: number } | null
}

function windowState(
  label: CapacityWindow['label'],
  nowMs: number,
  startsMs: number[],
  durationMs: number,
  limit: number,
): CapacityWindow {
  const active = startsMs.filter((startedAt) => nowMs - startedAt < durationMs).sort((a, b) => a - b)
  const remaining = Math.max(0, limit - active.length)
  return {
    label,
    used: active.length,
    limit,
    remaining,
    nextRequestAt: remaining > 0 || active.length === 0
      ? null
      : new Date(active[0] + durationMs).toISOString(),
  }
}

/** Pure projection of the same rolling windows enforced by the shared limiter. */
export function buildResearchCapacity(input: CapacityInput): ResearchCapacity {
  const estimatedFullRunRequests = input.estimatedFullRunRequests ?? COURTLISTENER_ESTIMATED_FULL_RUN_REQUESTS
  const windows = [
    windowState('1 hour', input.nowMs, input.startsMs, COURTLISTENER_WINDOW_MS.hour, input.hourLimit),
    windowState('24 hours', input.nowMs, input.startsMs, COURTLISTENER_WINDOW_MS.day, input.dayLimit),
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

  return {
    checkedAt: new Date(input.nowMs).toISOString(),
    workspace: input.workspace ?? null,
    courtlistener: {
      provider: 'CourtListener',
      shared: true,
      estimatedFullRunRequests,
      status,
      availableForRun,
      readyAt: status === 'wait' && readyAtMs > input.nowMs ? new Date(readyAtMs).toISOString() : null,
      cooldownDetail: cooldownUntil ? input.cooldown?.detail ?? null : null,
      windows,
    },
  }
}
