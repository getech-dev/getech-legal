// The first external pilot searches United States law only. This remains an
// external store so the picker contract can expand later without persisting
// legal-work state in browser storage.

import type { Jurisdiction } from '@getech/research/types'
import { PILOT_JURISDICTIONS } from '@/lib/research/pilot-jurisdictions'

export const JURISDICTION_NAME: Record<Jurisdiction, string> = {
  us: 'United States',
  ca: 'Canada',
  uk: 'United Kingdom',
  eu: 'Europe',
}

export const JURISDICTION_SHORT: Record<Jurisdiction, string> = {
  us: 'US',
  ca: 'Canada',
  uk: 'UK',
  eu: 'Europe',
}

const DEFAULT_SCOPE: Jurisdiction[] = ['us']
let cached: Jurisdiction[] | null = null
const listeners = new Set<() => void>()

function normalise(values: unknown): Jurisdiction[] {
  const requested = Array.isArray(values) ? values : []
  const kept = PILOT_JURISDICTIONS.filter((j) => requested.includes(j))
  return kept.length > 0 ? kept : DEFAULT_SCOPE
}

export function subscribeScope(onChange: () => void): () => void {
  listeners.add(onChange)
  return () => listeners.delete(onChange)
}

export function getScope(): Jurisdiction[] {
  if (cached === null) cached = DEFAULT_SCOPE
  return cached
}

export function getServerScope(): Jurisdiction[] {
  return DEFAULT_SCOPE
}

export function setScope(next: Jurisdiction[]): void {
  cached = normalise(next)
  for (const listener of listeners) listener()
}

export function scopeLabel(scope: Jurisdiction[]): string {
  if (scope.length >= PILOT_JURISDICTIONS.length) return 'US only'
  if (scope.length === 1) return `${JURISDICTION_SHORT[scope[0]]} only`
  return `${JURISDICTION_SHORT[scope[0]]} + ${scope.length - 1}`
}
