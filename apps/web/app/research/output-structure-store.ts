// Preferred memo organisation, mirrored in memory from the authenticated
// account preference. No legal-work setting is persisted in browser storage.

import type { OutputStructure } from '@getech/research/types'

const DEFAULT: OutputStructure = 'creac'
let cached: OutputStructure | null = null
const listeners = new Set<() => void>()

function normalise(value: unknown): OutputStructure {
  return value === 'irac' || value === 'ilac' || value === 'creac' ? value : DEFAULT
}

export function subscribeOutputStructure(onChange: () => void): () => void {
  listeners.add(onChange)
  return () => listeners.delete(onChange)
}

export function getOutputStructure(): OutputStructure {
  if (cached === null) cached = DEFAULT
  return cached
}

export function getServerOutputStructure(): OutputStructure {
  return DEFAULT
}

export function setOutputStructure(next: OutputStructure): void {
  cached = normalise(next)
  for (const listener of listeners) listener()
}

export const OUTPUT_STRUCTURE_LABEL: Record<OutputStructure, string> = {
  creac: 'CREAC',
  irac: 'IRAC',
  ilac: 'ILAC',
}
