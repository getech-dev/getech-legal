import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { moduleEnabled } from '@/app/_lib/modules'
import { Instrument_Sans, Newsreader } from 'next/font/google'
import { ResearchClient } from './research-client'
import '../workspace/workspace.css'
import './research.css'
import { requireSession } from '@/lib/auth/session'

// Same route-scoped type stack as the workspace mockup — the MVP wears the
// product's clothes without touching the marketing site's fonts.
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
  title: 'Research — Getech Legal',
  description: 'Statute and case-law research over connected authority repositories.',
  robots: { index: false, follow: false },
}

export default async function ResearchPage() {
  if (!moduleEnabled('legal')) notFound()
  if (process.env.PILOT_AUTH_ENABLED === 'true') {
    const session = await requireSession()
    if (!session.legalEnabled) notFound()
  }
  return (
    <div className={`${workspaceSans.variable} ${workspaceSerif.variable}`}>
      <div className="lw-root solo-rail">
        <div className="lw-frame">
          <div className="lw-scroll">
            <div className="lw-page">
              <ResearchClient />
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
