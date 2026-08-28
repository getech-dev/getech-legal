import { database } from '@getech/database'
import { requireApiSession } from '@/lib/auth/session'
import { sameOrigin } from '@/lib/auth/origin'

export const dynamic = 'force-dynamic'

export async function GET(): Promise<Response> {
  const session = await requireApiSession()
  if (session instanceof Response) return session
  const result = await database().query(
    `select research_output_structure from pilot_users where id = $1 and workspace_id = $2`,
    [session.userId, session.workspaceId],
  )
  return Response.json(
    { outputStructure: result.rows[0]?.research_output_structure ?? 'creac' },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}

export async function PUT(request: Request): Promise<Response> {
  if (!sameOrigin(request)) return Response.json({ error: 'Invalid request origin.' }, { status: 403 })
  const session = await requireApiSession()
  if (session instanceof Response) return session
  let body: { outputStructure?: unknown }
  try { body = await request.json() as { outputStructure?: unknown } }
  catch { return Response.json({ error: 'Invalid preference.' }, { status: 400 }) }
  if (body.outputStructure !== 'creac' && body.outputStructure !== 'irac' && body.outputStructure !== 'ilac') {
    return Response.json({ error: 'Invalid preference.' }, { status: 422 })
  }
  await database().query(
    `update pilot_users set research_output_structure = $1 where id = $2 and workspace_id = $3`,
    [body.outputStructure, session.userId, session.workspaceId],
  )
  return new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } })
}
