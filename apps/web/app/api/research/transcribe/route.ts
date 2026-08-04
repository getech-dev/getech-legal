import { requireApiSession } from '@/lib/auth/session'
import { sameOrigin } from '@/lib/auth/origin'
import { recordPilotEvent } from '@/lib/pilot/usage'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

const MAX_AUDIO_BYTES = 12 * 1024 * 1024
const AUDIO_TYPES = new Set(['audio/webm', 'audio/mp4', 'audio/mpeg', 'audio/wav', 'audio/ogg'])

export async function POST(request: Request): Promise<Response> {
  if (!sameOrigin(request)) return Response.json({ error: 'Invalid request origin.' }, { status: 403 })
  const session = await requireApiSession()
  if (session instanceof Response) return session
  if (!session.legalEnabled) return Response.json({ error: 'Legal is not enabled.' }, { status: 403 })
  const apiKey = process.env.OPENAI_API_KEY
  if (!apiKey) return Response.json({ error: 'Transcription is not configured.' }, { status: 503 })
  let input: FormData
  try { input = await request.formData() } catch { return Response.json({ error: 'Invalid recording.' }, { status: 400 }) }
  const audio = input.get('audio')
  const audioType = audio instanceof File ? audio.type.split(';')[0].toLowerCase() : ''
  if (!(audio instanceof File) || !AUDIO_TYPES.has(audioType) || audio.size < 1 || audio.size > MAX_AUDIO_BYTES) {
    return Response.json({ error: 'Record an audio note under 12 MB.' }, { status: 422 })
  }
  const outgoing = new FormData()
  outgoing.set('file', audio, `voice-note.${audio.type.split('/')[1] || 'webm'}`)
  outgoing.set('model', process.env.OPENAI_TRANSCRIPTION_MODEL || 'gpt-4o-mini-transcribe')
  try {
    const response = await fetch('https://api.openai.com/v1/audio/transcriptions', {
      method: 'POST', headers: { Authorization: `Bearer ${apiKey}` }, body: outgoing, signal: request.signal,
    })
    const data = await response.json() as { text?: string; error?: { message?: string } }
    if (!response.ok || !data.text?.trim()) throw new Error(data.error?.message || 'Transcription failed.')
    await recordPilotEvent(session, 'research.transcription', 'completed', { bytes: audio.size })
    return Response.json({ text: data.text.trim() }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (error) {
    await recordPilotEvent(session, 'research.transcription', 'failed')
    if (request.signal.aborted) return new Response(null, { status: 499 })
    return Response.json({ error: error instanceof Error ? error.message : 'Transcription failed.' }, { status: 502 })
  }
}
