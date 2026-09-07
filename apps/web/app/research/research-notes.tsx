import React from 'react'
import type { ResearchDelivery } from '@getech/research/types'

export function ResearchNotes({ delivery, scopeRecord = [] }: { delivery: ResearchDelivery; scopeRecord?: string[] }) {
  if (!delivery.notes.length && !scopeRecord.length) return null
  return (
    <details className="rs-memo-limitations rs-research-notes">
      <summary>Research notes · availability and scope</summary>
      <ul>{delivery.notes.map((note, index) => <li key={`${note.kind}-${index}`}>{note.text}</li>)}</ul>
      {scopeRecord.length > 0 && (
        <details className="rs-scope-record">
          <summary>Detailed scope record included in your download</summary>
          <ul>{scopeRecord.map((text, index) => <li key={index}>{text}</li>)}</ul>
        </details>
      )}
    </details>
  )
}
