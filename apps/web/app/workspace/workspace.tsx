'use client'

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { Bell, ChevronUp, LogOut, Menu, PanelLeft, Plus, Search, Settings, X } from 'lucide-react'
import type { Engine } from './data'
import { commands, firm } from './data'
import { getServerSidePref, getSidePref, setSidePref, subscribeSidePref } from './side-pref'
import {
  Billing,
  Chasing,
  Clients,
  Compare,
  Conflicts,
  Documents,
  Drafts,
  Impact,
  Inbox,
  Intake,
  Knowledge,
  Matter,
  Performance,
  Portal,
  Registers,
  Team,
  Today,
} from './screens'
// The Research nav item is the LIVE engine, not a mockup — same client as /research.
import { ResearchClient } from '@/app/research/research-client'
import '@/app/research/research.css'
import './workspace.css'

type NavSection = {
  group: string | null
  lane?: 'ops' | 'legal'
  items: [label: string, id: string, badge?: string][]
}

const ADMIN_ONLY = new Set(['intake', 'chasing', 'billing'])
const LEGAL_ONLY = new Set(['research', 'drafts', 'knowledge'])
const VALID_SCREENS = new Set([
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

function screenForEngine(screen: string, engine: Engine): string {
  const valid = VALID_SCREENS.has(screen) ? screen : 'today'
  if (engine === 'admin' && LEGAL_ONLY.has(valid)) return 'today'
  if (engine === 'legal' && ADMIN_ONLY.has(valid)) return 'today'
  return valid
}

function workspaceUrl(engine: Engine, screen: string): string {
  const url = new URL(window.location.href)
  url.searchParams.set('engine', engine)
  url.searchParams.set('screen', screen)
  return `${url.pathname}?${url.searchParams.toString()}${url.hash}`
}

// The engine switch swaps only the engine group; the Work spine never moves.
const navFor = (engine: Engine): NavSection[] => [
  { group: null, items: [['Today', 'today']] },
  {
    group: 'Work',
    items: [
      ['Inbox', 'inbox', '06'],
      ['Matters', 'matter', '24'],
      ['Clients', 'clients'],
      ['Conflicts', 'conflicts', '01'],
      ['Documents', 'documents'],
    ],
  },
  engine === 'admin'
    ? {
        group: 'Admin engine',
        lane: 'ops' as const,
        items: [
          ['Intake', 'intake', '07'],
          ['Chasing', 'chasing', '03'],
          ['Billing', 'billing'],
        ],
      }
    : {
        group: 'Legal engine',
        lane: 'legal' as const,
        items: [
          ['Research', 'research'],
          ['Drafts', 'drafts', '02'],
          ['Firm knowledge', 'knowledge'],
        ],
      },
  {
    group: 'Firm',
    items: [
      ['Team', 'team'],
      ['Performance', 'performance'],
      ['Registers', 'registers'],
      ['Impact', 'impact'],
    ],
  },
]

export function LegalWorkspace({
  enabledEngines,
  initialEngine = 'admin',
  initialScreen = 'today',
  pilotUser,
}: {
  enabledEngines: Engine[]
  initialEngine?: Engine
  initialScreen?: string
  pilotUser?: { name: string; role: 'owner' | 'member' }
}) {
  const signedInUser = pilotUser
    ? {
        name: pilotUser.name,
        initials: pilotUser.name.split(/\s+/).filter(Boolean).map((part) => part[0]).join('').slice(0, 2).toUpperCase(),
        role: pilotUser.role === 'owner' ? 'Pilot owner' : 'Pilot member',
      }
    : firm.user
  const [engine, setEngine] = useState<Engine>(initialEngine)
  const [screen, setScreen] = useState(() => screenForEngine(initialScreen, initialEngine))
  const [drawer, setDrawer] = useState(false)
  // Collapsible sidebar — more air for list/detail screens like Research.
  // Backed by an external store so the hydration pass uses the server snapshot
  // (open) and only then swaps to the stored preference. Reading localStorage
  // during render made the server emit `lw-root` and the client
  // `lw-root side-off` — a hydration mismatch.
  const sideCollapsed = useSyncExternalStore(subscribeSidePref, getSidePref, getServerSidePref)
  const [palette, setPalette] = useState(false)
  const [query, setQuery] = useState('')
  const [toast, setToast] = useState('')
  const timer = useRef<number | undefined>(undefined)
  const burgerRef = useRef<HTMLButtonElement>(null)
  const drawerCloseRef = useRef<HTMLButtonElement>(null)
  const drawerWasOpen = useRef(false)

  const notify = useCallback((message: string) => {
    setToast(message)
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setToast(''), 2400)
  }, [])

  const go = useCallback((id: string) => {
    setScreen(id)
    setDrawer(false)
    setPalette(false)
    window.history.pushState(null, '', workspaceUrl(engine, id))
    // Instant, not behavior:'smooth' — smooth scrolling is rAF-driven and
    // freezes mid-scroll in a backgrounded tab; a screen switch starts at top.
    window.scrollTo(0, 0)
  }, [engine])

  const switchEngine = useCallback((nextEngine: Engine) => {
    if (!enabledEngines.includes(nextEngine)) return
    const nextScreen = screenForEngine(screen, nextEngine)
    setEngine(nextEngine)
    setScreen(nextScreen)
    setDrawer(false)
    window.history.pushState(null, '', workspaceUrl(nextEngine, nextScreen))
  }, [enabledEngines, screen])

  useEffect(() => () => window.clearTimeout(timer.current), [])

  useEffect(() => {
    if (drawer) {
      drawerWasOpen.current = true
      drawerCloseRef.current?.focus()
      return
    }
    if (drawerWasOpen.current) {
      drawerWasOpen.current = false
      burgerRef.current?.focus()
    }
  }, [drawer])

  useEffect(() => {
    const onPopState = () => {
      const params = new URLSearchParams(window.location.search)
      const requestedEngine: Engine = params.get('engine') === 'legal' ? 'legal' : 'admin'
      const nextEngine = enabledEngines.includes(requestedEngine)
        ? requestedEngine
        : enabledEngines[0]
      const nextScreen = screenForEngine(params.get('screen') || 'today', nextEngine)
      setEngine(nextEngine)
      setScreen(nextScreen)
      setDrawer(false)
      setPalette(false)
    }
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [enabledEngines])

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === 'k' && (event.metaKey || event.ctrlKey)) {
        event.preventDefault()
        setQuery('')
        setPalette((open) => !open)
      }
      if (event.key === 'Escape') setPalette(false)
      if (event.key === 'Escape') setDrawer(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const nav = useMemo(() => navFor(engine), [engine])

  const results = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return commands
    return commands.filter(([label, hint]) => `${label} ${hint}`.toLowerCase().includes(q))
  }, [query])

  const runCommand = (label: string) => {
    if (label === 'Open the inbox') go('inbox')
    else if (label === 'Open a matter') go('matter')
    else if (label === 'Run a conflict check') go('conflicts')
    else if (label === 'Start a research run') go('research')
    else if (label === 'Draft from precedent') go('drafts')
    else if (label === 'Assign work') go('team')
    else if (label === 'See the team’s load') go('team')
    else if (label === 'Chase a document') go('chasing')
    else if (label === 'Raise an invoice') go('billing')
    else if (label === 'This month’s hours') go('impact')
    else {
      setPalette(false)
      notify(label)
    }
  }

  const toggleSide = () => setSidePref(!sideCollapsed)

  const trapDrawerFocus = (event: React.KeyboardEvent<HTMLElement>) => {
    if (!drawer || event.key !== 'Tab') return
    const focusable = Array.from(
      event.currentTarget.querySelectorAll<HTMLElement>(
        'button:not(:disabled), a[href], input:not(:disabled), [tabindex]:not([tabindex="-1"])',
      ),
    ).filter((element) => element.getClientRects().length > 0)
    if (focusable.length === 0) return
    const first = focusable[0]
    const last = focusable[focusable.length - 1]
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault()
      last.focus()
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault()
      first.focus()
    }
  }

  // Research runs single-rail: its own rail replaces the workspace nav and the
  // top bar, so the screen never carries two vertical lists at once.
  const soloRail = screen === 'research'

  return (
    <div
      className={['lw-root', sideCollapsed && 'side-off', soloRail && 'solo-rail']
        .filter(Boolean)
        .join(' ')}
    >
      <aside
        id="workspace-navigation"
        className={`lw-side ${drawer ? 'is-open' : ''}`}
        role={drawer ? 'dialog' : undefined}
        aria-modal={drawer || undefined}
        aria-label={drawer ? 'Workspace navigation' : undefined}
        onKeyDown={trapDrawerFocus}
      >
        <div className="lw-wordmark">
          <strong>{firm.name}</strong>
          <span>{firm.place}</span>
        </div>
        <button
          ref={drawerCloseRef}
          className="lw-side-close"
          aria-label="Close navigation"
          onClick={() => setDrawer(false)}
        >
          <X size={18} strokeWidth={1.8} />
        </button>

        <div className="lw-engine">
          <p className="lw-engine-label">Engines</p>
          <div className="lw-engine-track" role="group" aria-label="Engine">
            {(['admin', 'legal'] as Engine[]).map((e) => {
              const enabled = enabledEngines.includes(e)
              return (
              <button
                key={e}
                aria-pressed={engine === e}
                aria-disabled={!enabled}
                className={`${engine === e ? 'on' : ''} ${!enabled ? 'is-locked' : ''}`}
                onClick={() => switchEngine(e)}
                title={enabled ? undefined : `${e === 'admin' ? 'Admin' : 'Legal'} is not included in this pilot`}
              >
                {e === 'admin' ? 'Admin' : 'Legal'}
              </button>
              )
            })}
          </div>
        </div>

        <nav className="lw-side-nav" aria-label="Workspace">
          {nav.map((section, si) => (
            <div key={section.group ?? 'root'}>
              {section.group && (
                <p
                  className={`lw-group ${si === 0 ? 'first' : ''}`}
                  data-lane={section.lane}
                >
                  {section.group}
                </p>
              )}
              {section.items.map(([label, id, badge]) => (
                <button
                  key={id}
                  className={`lw-link ${screen === id ? 'is-active' : ''}`}
                  onClick={() => go(id)}
                >
                  {label}
                  {badge && <em>{badge}</em>}
                </button>
              ))}
            </div>
          ))}
        </nav>

        <div className="lw-side-foot">
          <details className="lw-account">
            <summary className="lw-me" aria-label={`Account: ${signedInUser.name}, ${signedInUser.role}`}>
              <span>{signedInUser.initials}</span>
              <span>
                <strong>{signedInUser.name}</strong>
                <small>{signedInUser.role}</small>
              </span>
              <ChevronUp size={14} aria-hidden="true" />
            </summary>
            <div className="lw-account-popover">
              <button
                className="lw-account-item"
                type="button"
                onClick={() => notify('Account settings')}
              >
                <Settings size={13} aria-hidden="true" />
                Account settings
              </button>
              {/* A plain form POST so sign-out still works without JavaScript;
                  the route checks the Origin header, which browsers send. */}
              <form method="post" action="/api/auth/logout">
                <button className="lw-account-item is-signout" type="submit">
                  <LogOut size={13} aria-hidden="true" />
                  Sign out
                </button>
              </form>
            </div>
          </details>
        </div>
      </aside>

      {drawer && (
        <button
          className="lw-veil-side"
          aria-label="Close navigation"
          onClick={() => setDrawer(false)}
        />
      )}

      <div className="lw-frame" inert={drawer ? true : undefined}>
        <header className="lw-top">
          <button
            ref={burgerRef}
            className="lw-burger"
            aria-label="Open navigation"
            aria-controls="workspace-navigation"
            aria-expanded={drawer}
            onClick={() => setDrawer(true)}
          >
            <Menu size={19} strokeWidth={1.7} />
          </button>

          <button
            className="lw-ghost lw-side-toggle"
            aria-label={sideCollapsed ? 'Show sidebar' : 'Hide sidebar'}
            title={sideCollapsed ? 'Show sidebar' : 'Hide sidebar'}
            onClick={toggleSide}
          >
            <PanelLeft size={17} strokeWidth={1.7} />
          </button>

          <button className="lw-omni" onClick={() => setPalette(true)}>
            <Search size={15} strokeWidth={1.7} />
            <span>Search matters, clients, precedent</span>
            <kbd>⌘K</kbd>
          </button>

          <div className="lw-top-right">
            <button
              className="lw-ghost"
              aria-label="Notifications"
              onClick={() => notify('Three notifications, none urgent')}
            >
              <Bell size={17} strokeWidth={1.6} />
              <i />
            </button>
            <button className="lw-solid" onClick={() => notify('New matter')}>
              <Plus size={15} strokeWidth={2} />
              <span>New matter</span>
            </button>
          </div>
        </header>

        <div className="lw-scroll">
          <div className="lw-page">
            {/* Keyed, but deliberately not wrapped in AnimatePresence mode="wait" —
                that would gate the swap on an exit animation completing, so a
                backgrounded tab (no rAF) would stop navigating entirely. */}
            <div key={`${screen}-${engine}`}>
              {screen === 'today' && (
                <Today go={go} notify={notify} engine={engine} ask={() => setPalette(true)} />
              )}
              {screen === 'inbox' && <Inbox go={go} notify={notify} engine={engine} />}
              {screen === 'matter' && <Matter go={go} notify={notify} engine={engine} />}
              {screen === 'clients' && <Clients go={go} notify={notify} engine={engine} />}
              {screen === 'conflicts' && <Conflicts go={go} notify={notify} engine={engine} />}
              {screen === 'research' && (
                <ResearchClient onExit={() => go('today')} user={signedInUser} />
              )}
              {screen === 'intake' && <Intake go={go} notify={notify} engine={engine} />}
              {screen === 'chasing' && <Chasing go={go} notify={notify} engine={engine} />}
              {screen === 'billing' && <Billing go={go} notify={notify} engine={engine} />}
              {screen === 'drafts' && <Drafts go={go} notify={notify} engine={engine} />}
              {screen === 'knowledge' && (
                <Knowledge go={go} notify={notify} engine={engine} ask={() => setPalette(true)} />
              )}
              {screen === 'compare' && <Compare go={go} notify={notify} engine={engine} />}
              {screen === 'team' && <Team go={go} notify={notify} engine={engine} />}
              {screen === 'performance' && <Performance go={go} notify={notify} engine={engine} />}
              {screen === 'registers' && <Registers go={go} notify={notify} engine={engine} />}
              {screen === 'portal' && <Portal go={go} notify={notify} engine={engine} />}
              {screen === 'documents' && <Documents go={go} notify={notify} engine={engine} />}
              {screen === 'impact' && <Impact />}
            </div>
          </div>
        </div>
      </div>

      {palette && (
        <div className="lw-veil" onClick={() => setPalette(false)}>
          <div className="lw-cmd" onClick={(event) => event.stopPropagation()}>
            <div className="lw-cmd-field">
              <Search size={16} strokeWidth={1.7} />
              <input
                autoFocus
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="What do you need?"
                aria-label="Command search"
              />
              <button
                className="lw-ghost"
                aria-label="Close search"
                onClick={() => setPalette(false)}
              >
                <X size={15} strokeWidth={1.8} />
              </button>
            </div>
            <ul>
              {results.map(([label, hint]) => (
                <li key={label}>
                  <button onClick={() => runCommand(label)}>
                    <strong>{label}</strong>
                    <small>{hint}</small>
                  </button>
                </li>
              ))}
              {results.length === 0 && (
                <li>
                  <button onClick={() => setPalette(false)}>
                    <strong>Nothing matches that</strong>
                    <small>Try a client name or a matter reference</small>
                  </button>
                </li>
              )}
            </ul>
            <div className="lw-cmd-foot">
              <span>↑ ↓ to move</span>
              <span>↵ to open</span>
              <span>esc to close</span>
            </div>
          </div>
        </div>
      )}

      <div className="lw-toast-wrap">
        {toast && (
          <div className="lw-toast" key={toast}>
            {toast}
          </div>
        )}
      </div>
    </div>
  )
}
