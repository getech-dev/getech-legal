export const dynamic = 'force-dynamic'

export async function GET(): Promise<Response> {
  return Response.json({ ok: true, service: 'getech-legal-web', at: new Date().toISOString() }, { headers: { 'Cache-Control': 'no-store' } })
}
