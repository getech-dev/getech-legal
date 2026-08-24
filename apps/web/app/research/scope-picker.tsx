'use client'

import { Globe } from 'lucide-react'
import type { Jurisdiction, ProviderStatus } from '@getech/research/types'

type ScopePickerProps = {
  scope: Jurisdiction[]
  providers: ProviderStatus[]
  onChange: (next: Jurisdiction[]) => void
  disabled?: boolean
}

/**
 * The external pilot is fixed to United States law. The broader jurisdiction
 * model remains internal for certification, but unavailable countries are not
 * presented as choices to pilot users.
 */
export function ScopePicker({}: ScopePickerProps) {
  return (
    <div
      className="rs-scope"
      style={{ borderColor: 'var(--card-line)', cursor: 'default', transition: 'none' }}
    >
      <Globe size={13} strokeWidth={1.7} aria-hidden="true" />
      <b>United States only</b>
    </div>
  )
}
