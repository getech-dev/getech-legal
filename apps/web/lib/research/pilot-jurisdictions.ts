import type { Jurisdiction } from '@getech/research/types'

/** Public pilot boundary. Internal adapters remain available for certification. */
export const PILOT_JURISDICTIONS: readonly Jurisdiction[] = ['us']

export function isPilotJurisdiction(value: unknown): value is Jurisdiction {
  return typeof value === 'string' && PILOT_JURISDICTIONS.includes(value as Jurisdiction)
}
