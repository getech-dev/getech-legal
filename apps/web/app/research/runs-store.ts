// Research history is an in-memory mirror of the authenticated server store.
// No legal-work content is persisted in browser storage.

import type { OutputStructure, ResearchRun } from '@getech/research/types'
import type { AlignmentAction, AlignmentPlan } from '@getech/research/alignment/types'

export type RunRecord = {
  id: string
  at: number
  revision?: number
  question: string
  followUps?: string[]
  assistantReplies?: string[]
  alignmentAction?: AlignmentAction
  phase?: 'preflight' | 'research'
  alignment?: AlignmentPlan
  outputStructure?: OutputStructure
  survey?: ResearchRun
  brief?: ResearchRun
}

const LIMIT = 40
const EMPTY: RunRecord[] = []

let cached: RunRecord[] | null = null
const listeners = new Set<() => void>()

export function subscribeRuns(onChange: () => void): () => void {
  listeners.add(onChange)
  return () => listeners.delete(onChange)
}

export function getRuns(): RunRecord[] {
  if (cached === null) cached = EMPTY
  return cached
}

export function getServerRuns(): RunRecord[] {
  return EMPTY
}

export function setRuns(next: RunRecord[]): void {
  cached = next.slice(0, LIMIT)
  for (const listener of listeners) listener()
}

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
