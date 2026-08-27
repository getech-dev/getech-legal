import { legalModuleUnavailable } from '@/app/api/_lib/modules'
import { requireApiSession } from '@/lib/auth/session'
import { recordPilotEvent } from '@/lib/pilot/usage'
import { guardResearchRequest } from '@getech/research/guard'
import { continueResearchConversation, type ConversationTurn } from '@getech/research/conversation'
import { readJsonBody, RequestBodyError } from '@getech/research/request-body'
import { problemFromError, STATUS_FOR } from '@getech/research/problems'

export const dynamic = 'force-dynamic'
export const maxDuration = 45

type Body = { conversation?: unknown; verifiedResearchContext?: unknown }

function boundedConversation(value: unknown): ConversationTurn[] {
  if (!Array.isArray(value)) return []
  return value.slice(-24).flatMap((item) => {
    if (!item || typeof item !== 'object') return []
    const raw = item as Record<string, unknown>
    if ((raw.role !== 'user' && raw.role !== 'assistant') || typeof raw.text !== 'string') return []
    const text = raw.text.trim().slice(0, 4_000)
    return text ? [{ role: raw.role, text }] : []
  })
}

export async function POST(request: Request): Promise<Response> {
  const unavailable = legalModuleUnavailable()
  if (unavailable) return unavailable
  const session = process.env.PILOT_AUTH_ENABLED === 'true' ? await requireApiSession() : null
  if (session instanceof Response) return session
  if (session && !session.legalEnabled) return Response.json({ error: 'Legal is not enabled.' }, { status: 403 })
  const requestGuard = guardResearchRequest(request, { authenticated: Boolean(session) })
  if (!requestGuard.ok) return Response.json({ error: requestGuard.detail }, { status: requestGuard.status })
  let body: Body
  try {
    body = await readJsonBody<Body>(request, 512 * 1024)
  } catch (error) {
    return Response.json({ error: error instanceof RequestBodyError ? error.message : 'The request body was not valid JSON.' }, { status: error instanceof RequestBodyError ? error.status : 400 })
  }
  const conversation = boundedConversation(body.conversation)
  if (!conversation.length || conversation.at(-1)?.role !== 'user') return Response.json({ error: 'Add a message to continue the conversation.' }, { status: 400 })
  const verifiedResearchContext = typeof body.verifiedResearchContext === 'string'
    ? body.verifiedResearchContext.trim().slice(0, 30_000)
    : undefined
  try {
    const decision = await continueResearchConversation({ conversation, verifiedResearchContext })
    if (session) void recordPilotEvent(session, 'research.conversation', decision.researchReady ? 'escalated' : 'replied', { turns: conversation.length }).catch(() => {})
    return Response.json(decision, { headers: { 'Cache-Control': 'no-store' } })
  } catch (error) {
    // Never pass a provider's own words to the client: an exhausted balance
    // arrives as "You have no credits remaining… platform.openai.com/billing",
    // which names the vendor and is useless to the lawyer reading it.
    const problem = problemFromError(error)
    if (session) void recordPilotEvent(session, 'research.conversation', 'failed', { problem: problem.code }).catch(() => {})
    return Response.json(
      { error: problem.detail, title: problem.title, remedy: problem.remedy, code: problem.code, retryable: problem.retryable },
      { status: STATUS_FOR[problem.code] },
    )
  }
}
