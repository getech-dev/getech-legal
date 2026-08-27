import { Instrument_Sans, Newsreader } from 'next/font/google'

// Route-scoped type stack shared by /workspace and /research. Declared once so
// both routes reuse a single font instance: declaring them per-route produces
// duplicate @font-face rules and preload links that never match the instance
// actually applied.
export const workspaceSans = Instrument_Sans({
  subsets: ['latin'],
  variable: '--lw-sans',
  display: 'swap',
})

export const workspaceSerif = Newsreader({
  subsets: ['latin'],
  variable: '--lw-serif',
  display: 'swap',
})
