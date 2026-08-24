import { requireApiSession } from '@/lib/auth/session'
import { sameOrigin } from '@/lib/auth/origin'
import { AttachmentInputError, deleteAttachment, MAX_ATTACHMENTS, saveAttachment } from '@/lib/research/attachments'
import { recordPilotEvent } from '@/lib/pilot/usage'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

function publicUploadFailure(error: unknown): { message: string; status: number } {
  if (error instanceof AttachmentInputError) return { message: error.message, status: error.status }
  return { message: 'The document could not be uploaded.', status: 500 }
}

export async function POST(request: Request): Promise<Response> {
  if (!sameOrigin(request)) return Response.json({ error: 'Invalid request origin.' }, { status: 403 })
  const session = await requireApiSession()
  if (session instanceof Response) return session
  if (!session.legalEnabled) return Response.json({ error: 'Legal is not enabled.' }, { status: 403 })
  let form: FormData
  try { form = await request.formData() } catch { return Response.json({ error: 'Invalid upload.' }, { status: 400 }) }
  const files = form.getAll('files').filter((item): item is File => item instanceof File)
  if (!files.length || files.length > MAX_ATTACHMENTS) return Response.json({ error: `Choose 1 to ${MAX_ATTACHMENTS} documents.` }, { status: 400 })
  const attachments = []
  try {
    for (const file of files) attachments.push(await saveAttachment(session, file))
    await recordPilotEvent(session, 'research.attachment', 'uploaded', { count: attachments.length })
    return Response.json({ attachments }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (error) {
    await Promise.allSettled(attachments.map((item) => deleteAttachment(session, item.id)))
    const failure = publicUploadFailure(error)
    await recordPilotEvent(session, 'research.attachment', 'failed')
    return Response.json({ error: failure.message }, { status: failure.status })
  }
}
