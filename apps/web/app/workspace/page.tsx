import type { Metadata } from 'next'
import { Instrument_Sans, Newsreader } from 'next/font/google'
import { LegalWorkspace } from './workspace'
import type { Engine } from './data'
import { moduleEnabled } from '@/app/_lib/modules'
import { requireSession } from '@/lib/auth/session'

export const dynamic = 'force-dynamic'

// Scoped to this route only — the rest of the site keeps its own type stack.
const workspaceSans = Instrument_Sans({
  subsets: ['latin'],
  variable: '--lw-sans',
  display: 'swap',
})

const workspaceSerif = Newsreader({
  subsets: ['latin'],
  variable: '--lw-serif',
  display: 'swap',
})

export const metadata: Metadata = {
  title: 'Workspace',
  description: 'Admin and legal work on a single matter spine.',
  robots: { index: false, follow: false },
}

const SCREENS = new Set([
  'today',
  'inbox',
  'matter',
  'clients',
  'conflicts',
  'documents',
  'intake',
  'chasing',
  'billing',
  'research',
  'drafts',
  'knowledge',
  'compare',
  'team',
  'performance',
  'registers',
  'portal',
  'impact',
])
const ADMIN_ONLY = new Set(['intake', 'chasing', 'billing'])
const LEGAL_ONLY = new Set(['research', 'drafts', 'knowledge'])

function one(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value
}

export default async function LegalWorkspacePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const pilot = process.env.PILOT_AUTH_ENABLED === 'true' ? await requireSession() : null
  const adminEnabled = moduleEnabled('admin') && (pilot?.adminEnabled ?? true)
  const legalEnabled = moduleEnabled('legal') && (pilot?.legalEnabled ?? true)
  const enabledEngines: Engine[] = [
    ...(adminEnabled ? (['admin'] as const) : []),
    ...(legalEnabled ? (['legal'] as const) : []),
  ]
  if (enabledEngines.length === 0) {
    throw new Error('At least one of MODULE_ADMIN or MODULE_LEGAL must be enabled')
  }
  const query = await searchParams
  const requestedEngine = one(query.engine)
  const requested: Engine = requestedEngine === 'legal' ? 'legal' : 'admin'
  const initialEngine: Engine = enabledEngines.includes(requested) ? requested : enabledEngines[0]
  const requestedScreen = one(query.screen)
  const validScreen = requestedScreen && SCREENS.has(requestedScreen) ? requestedScreen : 'today'
  const initialScreen =
    (initialEngine === 'admin' && LEGAL_ONLY.has(validScreen)) ||
    (initialEngine === 'legal' && ADMIN_ONLY.has(validScreen))
      ? 'today'
      : validScreen

  return (
    <div className={`${workspaceSans.variable} ${workspaceSerif.variable}`}>
      <LegalWorkspace
        enabledEngines={enabledEngines}
        initialEngine={initialEngine}
        initialScreen={initialScreen}
        pilotUser={pilot ? { name: pilot.displayName, role: pilot.role } : undefined}
      />
    </div>
  )
}
