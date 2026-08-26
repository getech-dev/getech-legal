import 'server-only'

import { createHash, createHmac, timingSafeEqual } from 'node:crypto'
import type { AlignmentPlan } from '@getech/research/alignment/types'

type ApprovalSubject = { workspaceId?: string; userId?: string }

function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`
  if (value && typeof value === 'object') {
    return `{${Object.entries(value as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)).map(([key, item]) => `${JSON.stringify(key)}:${stable(item)}`).join(',')}}`
  }
  return JSON.stringify(value)
}

function secret(): string | null {
  const value = process.env.RESEARCH_SESSION_SECRET
  return value && value.length >= 32 ? value : null
}

function digest(value: string): string {
  return createHash('sha256').update(value).digest('hex')
}

function subjectKey(subject: ApprovalSubject): string {
  return `${subject.workspaceId ?? 'local'}:${subject.userId ?? 'local'}`
}

export function issueAlignmentApproval(plan: AlignmentPlan, question: string, subject: ApprovalSubject, now = Date.now()): string | null {
  const key = secret()
  if (!key) return null
  const payload = Buffer.from(JSON.stringify({
    plan: digest(stable(plan)),
    question: digest(question.trim()),
    subject: subjectKey(subject),
    expiresAt: now + 30 * 60_000,
  })).toString('base64url')
  const signature = createHmac('sha256', key).update(payload).digest('base64url')
  return `${payload}.${signature}`
}

export function verifyAlignmentApproval(token: unknown, plan: AlignmentPlan, question: string, subject: ApprovalSubject, now = Date.now()): boolean {
  const key = secret()
  if (!key || typeof token !== 'string') return false
  const [payload, supplied, extra] = token.split('.')
  if (!payload || !supplied || extra) return false
  const expected = createHmac('sha256', key).update(payload).digest()
  let suppliedBytes: Buffer
  try { suppliedBytes = Buffer.from(supplied, 'base64url') } catch { return false }
  if (suppliedBytes.length !== expected.length || !timingSafeEqual(suppliedBytes, expected)) return false
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as Record<string, unknown>
    return parsed.plan === digest(stable(plan)) && parsed.question === digest(question.trim()) &&
      parsed.subject === subjectKey(subject) && typeof parsed.expiresAt === 'number' && parsed.expiresAt >= now
  } catch { return false }
}
