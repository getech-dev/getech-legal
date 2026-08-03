// Research history, as an external store.
//
// Same reasoning as the workspace sidebar preference: stored history is a
// client-only fact. Reading it during render mismatches hydration; loading it
// from an effect body is a cascading render. useSyncExternalStore uses the
// server snapshot (an empty list) for the hydration pass and swaps to the real
// history immediately after, with no setState involved.

import type { ResearchRun } from '@getech/research/types'
import type { AlignmentPlan } from '@getech/research/alignment/types'

export type RunRecord = {
  id: string
  at: number
  question: string
  alignment?: AlignmentPlan
  survey?: ResearchRun
  brief?: ResearchRun
}

const KEY = 'getech.research.runs'
const LIMIT = 40

/** Stable identity — a fresh [] every call would loop useSyncExternalStore. */
const EMPTY: RunRecord[] = []

let cached: RunRecord[] | null = null
const listeners = new Set<() => void>()

function read(): RunRecord[] {
  try {
    const stored = JSON.parse(localStorage.getItem(KEY) || '[]') as RunRecord[]
    return Array.isArray(stored) ? stored.slice(0, LIMIT) : EMPTY
  } catch {
    return EMPTY
  }
}

export function subscribeRuns(onChange: () => void): () => void {
  listeners.add(onChange)
  return () => listeners.delete(onChange)
}

export function getRuns(): RunRecord[] {
  if (cached === null) cached = read()
  return cached
}

export function getServerRuns(): RunRecord[] {
  return EMPTY
}

export function setRuns(next: RunRecord[]): void {
  cached = next.slice(0, LIMIT)
  try {
    localStorage.setItem(KEY, JSON.stringify(cached))
  } catch {
    // Private browsing — history is optional.
  }
  for (const listener of listeners) listener()
}

// ---------------------------------------------------------------- the clock
// The greeting depends on the time of day, which the server cannot know. Read
// once and cache, so the snapshot is stable across renders.
let mountedAt: number | null = null

export function subscribeClock(): () => void {
  return () => {}
}

export function getClock(): number {
  if (mountedAt === null) mountedAt = Date.now()
  return mountedAt
}

export function getServerClock(): number | null {
  return null
}
