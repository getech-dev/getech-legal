'use client'

import { useEffect, useRef, useState } from 'react'
import { Check, ChevronDown, Globe } from 'lucide-react'
import {
  ALL_JURISDICTIONS,
  SELECTABLE_JURISDICTIONS,
  impliedBy,
  isComingSoon,
} from '@getech/research/types'
import type { Jurisdiction, ProviderStatus } from '@getech/research/types'
import { JURISDICTION_NAME, JURISDICTION_SHORT, scopeLabel } from './scope-store'

// One quiet control that always says which law is being searched, and opens
// only when asked. The panel exists to carry what a row of chips cannot: how
// many repositories sit behind each jurisdiction, and which are still waiting
// for a key. Narrowing the scope is a real speed win — it skips repositories —
// so this is a working control, not a tidiness one.

type ScopePickerProps = {
  scope: Jurisdiction[]
  providers: ProviderStatus[]
  onChange: (next: Jurisdiction[]) => void
  /** The panel cannot be open while a run is in flight — Esc belongs to Stop. */
  disabled?: boolean
}

/** Height the menu needs below the pill before it will drop downward. */
const MENU_SPACE = 210

type Coverage = { total: number; connected: number; pending: string[] }

function coverageFor(providers: ProviderStatus[], jurisdiction: Jurisdiction): Coverage {
  const mine = providers.filter((p) => p.jurisdiction === jurisdiction)
  return {
    total: mine.length,
    connected: mine.filter((p) => p.connected).length,
    pending: mine.filter((p) => !p.connected).map((p) => p.label),
  }
}

export function ScopePicker({ scope, providers, onChange, disabled }: ScopePickerProps) {
  const [wantOpen, setWantOpen] = useState(false)
  const [dropUp, setDropUp] = useState(false)
  const [blocked, setBlocked] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)

  /**
   * A dropdown drops down. It only flips up when there is no room below —
   * which is the docked composer at the bottom of the screen, and not the
   * centred one on an empty canvas. Measured in the handler, not an effect.
   */
  function openMenu(e: React.MouseEvent<HTMLButtonElement>) {
    if (!wantOpen) {
      const box = e.currentTarget.getBoundingClientRect()
      setDropUp(window.innerHeight - box.bottom < MENU_SPACE)
    }
    setWantOpen((v) => !v)
  }

  // Derived, not synced: a run starting closes the panel without an effect
  // writing state, and reopens nothing when the run ends.
  const open = wantOpen && !disabled

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setWantOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        // Close the panel and stop here: while it is open, Escape is the
        // panel's, not the run's.
        e.stopPropagation()
        setWantOpen(false)
      }
    }
    document.addEventListener('mousedown', onDown)
    window.addEventListener('keydown', onKey, true)
    return () => {
      document.removeEventListener('mousedown', onDown)
      window.removeEventListener('keydown', onKey, true)
    }
  }, [open])

  function toggle(jurisdiction: Jurisdiction) {
    if (isComingSoon(jurisdiction) || impliedBy(jurisdiction)) return
    const on = scope.includes(jurisdiction)
    if (on && scope.length === 1) {
      // Searching nothing is not a state worth reaching.
      setBlocked(true)
      window.setTimeout(() => setBlocked(false), 2200)
      return
    }
    onChange(
      on
        ? scope.filter((j) => j !== jurisdiction)
        : SELECTABLE_JURISDICTIONS.filter((j) => j === jurisdiction || scope.includes(j)),
    )
  }

  const all = scope.length >= SELECTABLE_JURISDICTIONS.length

  return (
    <div className="rs-scope-root" ref={rootRef}>
      {open && (
        <div
          className={`rs-scope-menu ${dropUp ? 'up' : ''}`}
          role="group"
          aria-label="Search which law"
        >
          {ALL_JURISDICTIONS.map((jurisdiction) => {
            const soon = isComingSoon(jurisdiction)
            // Europe has no box of its own: it is carried by the UK, because
            // Convention authority is UK law. Shown rather than hidden, so the
            // repositories behind it stay visible and nobody has to guess
            // whether a UK run reached Strasbourg.
            const carrier = impliedBy(jurisdiction)
            const on = carrier
              ? scope.includes(carrier)
              : !soon && scope.includes(jurisdiction)
            const cover = coverageFor(providers, jurisdiction)
            const partial = cover.connected < cover.total
            const fixed = soon || Boolean(carrier)
            return (
              <button
                key={jurisdiction}
                className={`rs-scope-opt ${on ? 'on' : ''} ${soon ? 'soon' : ''} ${carrier ? 'implied' : ''}`}
                onClick={() => toggle(jurisdiction)}
                disabled={fixed}
                aria-pressed={fixed ? undefined : on}
                aria-disabled={fixed || undefined}
                title={
                  soon
                    ? 'Not yet offered — Canadian case-law coverage is too narrow to answer on'
                    : carrier
                      ? `Human rights judgments are searched with ${JURISDICTION_NAME[carrier]} — the Convention is part of UK law. EU law is searched only where the matter turns on it.`
                      : partial
                        ? `${cover.pending.join(', ')} awaiting a key`
                        : undefined
                }
              >
                <span className="rs-scope-box">
                  {on && <Check size={11} strokeWidth={3.4} />}
                </span>
                <span className="rs-scope-name">{JURISDICTION_NAME[jurisdiction]}</span>
                {soon ? (
                  <span className="rs-scope-n soon">Soon</span>
                ) : carrier ? (
                  <span className="rs-scope-n">with {JURISDICTION_SHORT[carrier]}</span>
                ) : (
                  cover.total > 0 && (
                    <span className={`rs-scope-n ${partial ? 'part' : ''}`}>
                      {partial ? `${cover.connected}/${cover.total}` : cover.total}
                    </span>
                  )
                )}
              </button>
            )
          })}

          {blocked && <p className="rs-scope-warn">Keep at least one.</p>}

          {!all && (
            <button className="rs-scope-all" onClick={() => onChange(SELECTABLE_JURISDICTIONS)}>
              Select all
            </button>
          )}
        </div>
      )}

      <button
        type="button"
        className={`rs-scope ${open ? 'is-open' : ''}`}
        onClick={openMenu}
        disabled={disabled}
        aria-expanded={open}
        aria-haspopup="true"
        title="Choose which law to search"
      >
        <Globe size={13} strokeWidth={1.7} />
        <b>{scopeLabel(scope)}</b>
        <ChevronDown size={11} strokeWidth={2} className="rs-scope-car" />
      </button>
    </div>
  )
}
