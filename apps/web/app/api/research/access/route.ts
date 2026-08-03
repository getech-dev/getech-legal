import { legalModuleUnavailable } from '@/app/api/_lib/modules'
import { requireApiSession } from '@/lib/auth/session'

export const dynamic = 'force-dynamic'

export async function GET(): Promise<Response> {
  const unavailable = legalModuleUnavailable()
  if (unavailable) return unavailable
  if (process.env.PILOT_AUTH_ENABLED === 'true') {
    const session = await requireApiSession()
    if (session instanceof Response) return session
    if (!session.legalEnabled) return Response.json({ error: 'Legal is not enabled for this workspace.' }, { status: 403 })
  }
  return Response.json({ required: false, authenticated: true }, { headers: { 'Cache-Control': 'no-store' } })
}

export async function POST(): Promise<Response> {
  return GET()
}

export async function DELETE(): Promise<Response> {
  return Response.json({ authenticated: true })
}
