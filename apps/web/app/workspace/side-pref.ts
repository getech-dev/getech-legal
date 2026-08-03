// Sidebar-collapsed preference, as an external store.
//
// This exists to satisfy two rules that pull against each other: reading
// localStorage during render is a hydration mismatch (the server has no
// preference), and setting state from an effect body is a cascading render.
// useSyncExternalStore resolves both — React uses the server snapshot for the
// hydration pass, then swaps to the client snapshot, with no setState anywhere.

const KEY = 'lw.side.collapsed'

let cached: boolean | null = null
const listeners = new Set<() => void>()

export function subscribeSidePref(onChange: () => void): () => void {
  listeners.add(onChange)
  return () => listeners.delete(onChange)
}

/** Client snapshot — read once, then served from cache so the value is stable. */
export function getSidePref(): boolean {
  if (cached === null) {
    try {
      cached = localStorage.getItem(KEY) === '1'
    } catch {
      cached = false
    }
  }
  return cached
}

/** Server (and hydration) snapshot — the sidebar is open until told otherwise. */
export function getServerSidePref(): boolean {
  return false
}

export function setSidePref(collapsed: boolean): void {
  cached = collapsed
  try {
    localStorage.setItem(KEY, collapsed ? '1' : '0')
  } catch {
    // Private browsing — the preference just won't persist.
  }
  for (const listener of listeners) listener()
}
