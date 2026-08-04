import { requireApiSession } from '@/lib/auth/session'
import { sameOrigin } from '@/lib/auth/origin'
import { deleteAttachment } from '@/lib/research/attachments'

export const dynamic = 'force-dynamic'

export async function DELETE(request: Request, context: { params: Promise<{ id: string }> }): Promise<Response> {
  if (!sameOrigin(request)) return Response.json({ error: 'Invalid request origin.' }, { status: 403 })
  const session = await requireApiSession()
  if (session instanceof Response) return session
  if (!session.legalEnabled) return Response.json({ error: 'Legal is not enabled.' }, { status: 403 })
  const { id } = await context.params
  if (!/^[0-9a-f-]{36}$/i.test(id)) return Response.json({ error: 'Invalid attachment.' }, { status: 400 })
  try {
    return (await deleteAttachment(session, id)) ? new Response(null, { status: 204 }) : Response.json({ error: 'Attachment not found.' }, { status: 404 })
  } catch {
    return Response.json({ error: 'The attachment could not be removed.' }, { status: 502 })
  }
}
