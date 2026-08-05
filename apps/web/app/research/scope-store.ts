// Which law to search — a persisted preference, as an external store.
//
// Same pattern as the sidebar preference and the research history: reading
// localStorage during render is a hydration mismatch, and setting state from
// an effect body is a cascading render. useSyncExternalStore serves the server
// snapshot (US) for hydration, then swaps to any choice the user stored.

import { SELECTABLE_JURISDICTIONS } from "@getech/research/types";
import type { Jurisdiction } from "@getech/research/types";

export const JURISDICTION_NAME: Record<Jurisdiction, string> = {
  us: "United States",
  ca: "Canada",
  uk: "United Kingdom",
  eu: "Europe",
};

/** Short form, for the pill where space is tight. */
export const JURISDICTION_SHORT: Record<Jurisdiction, string> = {
  us: "US",
  ca: "Canada",
  uk: "UK",
  eu: "Europe",
};

const KEY = "getech.research.scope";
const DEFAULT_SCOPE: Jurisdiction[] = ["us"];

let cached: Jurisdiction[] | null = null;
const listeners = new Set<() => void>();

/**
 * Canonical order, no duplicates, never empty. US is the first-use fallback;
 * an explicit multi-jurisdiction choice remains persisted and is not reset.
 */
function normalise(values: unknown): Jurisdiction[] {
  const requested = Array.isArray(values) ? values : [];
  const kept = SELECTABLE_JURISDICTIONS.filter((j) => requested.includes(j));
  return kept.length > 0 ? kept : DEFAULT_SCOPE;
}

function read(): Jurisdiction[] {
  try {
    const stored = localStorage.getItem(KEY);
    if (!stored) return DEFAULT_SCOPE;
    const parsed = normalise(JSON.parse(stored));
    // Everything selected is the default — return the shared array so the
    // snapshot identity stays stable across reads.
    return parsed.length === SELECTABLE_JURISDICTIONS.length ? SELECTABLE_JURISDICTIONS : parsed;
  } catch {
    return DEFAULT_SCOPE;
  }
}

export function subscribeScope(onChange: () => void): () => void {
  listeners.add(onChange);
  return () => listeners.delete(onChange);
}

export function getScope(): Jurisdiction[] {
  if (cached === null) cached = read();
  return cached;
}

export function getServerScope(): Jurisdiction[] {
  return DEFAULT_SCOPE;
}

export function setScope(next: Jurisdiction[]): void {
  cached = normalise(next);
  try {
    localStorage.setItem(KEY, JSON.stringify(cached));
  } catch {
    // Private browsing — the preference just won't persist.
  }
  for (const listener of listeners) listener();
}

/** "Everywhere" · "US only" · "US + 2" — the scope in as few words as possible. */
export function scopeLabel(scope: Jurisdiction[]): string {
  if (scope.length >= SELECTABLE_JURISDICTIONS.length) return "Everywhere";
  if (scope.length === 1) return `${JURISDICTION_SHORT[scope[0]]} only`;
  return `${JURISDICTION_SHORT[scope[0]]} + ${scope.length - 1}`;
}
