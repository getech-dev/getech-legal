import { moduleEnabled } from '@/app/_lib/modules'

export function legalModuleUnavailable(): Response | undefined {
  if (moduleEnabled('legal')) return undefined
  return Response.json({ error: 'Not found' }, { status: 404 })
}
