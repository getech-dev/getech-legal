// Research history is an in-memory mirror of the authenticated server store.
// No legal-work content is persisted in browser storage.

import type { OutputStructure, ResearchRun } from '@getech/research/types'
import type { AlignmentAction, AlignmentPlan, ResearchConversationMessage } from '@getech/research/alignment/types'

export type RunRecord = {
  id: string
  at: number
  revision?: number
  question: string
  parentRecordId?: string
  followUps?: string[]
  assistantReplies?: string[]
  postResearchMessages?: ResearchConversationMessage[]
  alignmentAction?: AlignmentAction
  phase?: 'preflight' | 'research'
  alignment?: AlignmentPlan
  outputStructure?: OutputStructure
  survey?: ResearchRun
  brief?: ResearchRun
}

/** Normalize the legacy split speaker arrays into one valid alternating chat. */
export function preflightMessages(
  question: string,
  assistantReplies: string[] = [],
  followUps: string[] = [],
): ResearchConversationMessage[] {
  // A valid preflight has one initial assistant response plus one response for
  // each user follow-up. Retry-only planning messages can make older records
  // longer; retain the newest coherent window instead of rendering a monologue.
  const replyCount = Math.min(assistantReplies.length, followUps.length + 1)
  const replies = assistantReplies.slice(-replyCount)
  // A user turn may legitimately trail the conversation while its reply is in
  // flight, but malformed history must never yield adjacent same-role turns.
  const followups = followUps.slice(-Math.min(followUps.length, replies.length))
  const messages: ResearchConversationMessage[] = [{ id: 'matter', role: 'user', text: question }]
  for (let index = 0; index < Math.max(replies.length, followups.length); index += 1) {
    if (replies[index]) messages.push({ id: `assistant-${index}`, role: 'assistant', text: replies[index] })
    if (followups[index]) messages.push({ id: `follow-up-${index}`, role: 'user', text: followups[index] })
  }
  return messages
}

export const CONVERSATION_TURN_LIMIT = 24
export const CONVERSATION_TURN_CHARACTER_LIMIT = 4_000

export function conversationContextUsage(messages: ResearchConversationMessage[]): {
  turns: number
  percent: number
  nearLimit: boolean
} {
  const turns = messages.length
  const retained = messages.slice(-CONVERSATION_TURN_LIMIT)
  const characters = retained.reduce(
    (total, message) => total + Math.min(message.text.length, CONVERSATION_TURN_CHARACTER_LIMIT),
    0,
  )
  const turnPressure = turns / CONVERSATION_TURN_LIMIT
  const characterPressure = characters / (CONVERSATION_TURN_LIMIT * CONVERSATION_TURN_CHARACTER_LIMIT)
  const percent = Math.min(100, Math.round(Math.max(turnPressure, characterPressure) * 100))
  return { turns, percent, nearLimit: turns >= 20 || percent >= 80 }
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
