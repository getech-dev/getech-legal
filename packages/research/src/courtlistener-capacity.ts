/** Shared CourtListener safety envelope used by the enforcer and capacity UI. */
export const COURTLISTENER_DEFAULT_LIMITS = {
  minute: 9,
  hour: 70,
  day: 285,
} as const

export const COURTLISTENER_WINDOW_MS = {
  minute: 60_500,
  hour: 3_600_500,
  day: 86_400_500,
} as const

/** Conservative observed upper bound for one complete US research run. */
export const COURTLISTENER_ESTIMATED_FULL_RUN_REQUESTS = 30
