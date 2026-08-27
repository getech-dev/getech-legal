import { database } from '@getech/database'
import { requireApiSession } from '@/lib/auth/session'
import { sameOrigin } from '@/lib/auth/origin'

export const dynamic = 'force-dynamic'

const MAX_HISTORY = 40
const MAX_RECORD_BYTES = 5 * 1024 * 1024
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

async function sessionWithLegal() {
  const session = await requireApiSession()
  if (session instanceof Response) return session
  if (!session.legalEnabled) return Response.json({ error: 'Legal is not enabled.' }, { status: 403 })
  return session
}

export async function GET(request: Request): Promise<Response> {
  const session = await sessionWithLegal()
  if (session instanceof Response) return session
  const requestedId = new URL(request.url).searchParams.get('id')
  if (requestedId) {
    if (!UUID.test(requestedId)) return Response.json({ error: 'Invalid research id.' }, { status: 400 })
    const selected = await database().query(
      `select record from pilot_research_history
        where workspace_id = $1 and user_id = $2 and id = $3 and expires_at > now()
        limit 1`,
      [session.workspaceId, session.userId, requestedId],
    )
    return Response.json(
      { runs: selected.rows.map((row) => row.record) },
      { headers: { 'Cache-Control': 'no-store' } },
    )
  }
  const result = await database().query(
    `select record from pilot_research_history
      where workspace_id = $1 and user_id = $2 and expires_at > now()
      order by occurred_at desc limit $3`,
    [session.workspaceId, session.userId, MAX_HISTORY],
  )
  return Response.json({ runs: result.rows.map((row) => row.record) }, { headers: { 'Cache-Control': 'no-store' } })
}

export async function PUT(request: Request): Promise<Response> {
  if (!sameOrigin(request)) return Response.json({ error: 'Invalid request origin.' }, { status: 403 })
  const session = await sessionWithLegal()
  if (session instanceof Response) return session

  let record: Record<string, unknown>
  try { record = (await request.json()) as Record<string, unknown> }
  catch { return Response.json({ error: 'Invalid research record.' }, { status: 400 }) }
  const encoded = JSON.stringify(record)
  if (!UUID.test(String(record.id ?? '')) || !Number.isFinite(record.at) ||
      (record.revision !== undefined && (!Number.isFinite(record.revision) || Number(record.revision) < 0)) ||
      typeof record.question !== 'string' || record.question.trim().length < 1 ||
      record.question.length > 120_000 || Buffer.byteLength(encoded, 'utf8') > MAX_RECORD_BYTES) {
    return Response.json({ error: 'Invalid research record.' }, { status: 422 })
  }

  await database().query(
    `insert into pilot_research_history (id, workspace_id, user_id, question, record, occurred_at)
     values ($1, $2, $3, $4, $5::jsonb, to_timestamp($6 / 1000.0))
     on conflict (workspace_id, user_id, id) do update set
       question = excluded.question, record = excluded.record,
       occurred_at = excluded.occurred_at, expires_at = now() + interval '7 days', updated_at = now()
     where
       coalesce((excluded.record->>'revision')::numeric, 0) >=
         coalesce((pilot_research_history.record->>'revision')::numeric, 0)
       and (not (pilot_research_history.record ? 'survey') or (excluded.record ? 'survey'))
       and (not (pilot_research_history.record ? 'brief') or (excluded.record ? 'brief'))`,
    [record.id, session.workspaceId, session.userId, record.question, encoded, record.at],
  )
  return new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } })
}

export async function DELETE(request: Request): Promise<Response> {
  if (!sameOrigin(request)) return Response.json({ error: 'Invalid request origin.' }, { status: 403 })
  const session = await sessionWithLegal()
  if (session instanceof Response) return session
  await database().query(`delete from pilot_research_history where workspace_id = $1 and user_id = $2`, [session.workspaceId, session.userId])
  return new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } })
}
