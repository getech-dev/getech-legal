'use client'

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import {
  ArrowUp,
  ArrowUpRight,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Copy,
  Check,
  Download,
  Info,
  Mic,
  Plus,
  RotateCw,
  ShieldAlert,
  Square,
  Trash2,
  X,
} from 'lucide-react'
import type {
  Jurisdiction,
  LegalSource,
  ProviderStatus,
  ResearchProblem,
  ResearchRun,
  OutputStructure,
} from '@getech/research/types'
import { MANDATORY_CAVEAT, memoToDocument, prepareMemo } from '@getech/research/citation'
import { requiredAttributions } from '@getech/research/licensing'
import { splitByUsableText, usableByProvider } from '@getech/research/evidence'
import type { RunRecord } from './runs-store'
import type { AlignmentPlan, AlignmentResponse } from '@getech/research/alignment/types'
import { SYSTEMS_BY_JURISDICTION, type LegalSystem } from '@getech/research/legal-system'
import {
  getClock,
  getRuns,
  getServerClock,
  getServerRuns,
  setRuns,
  subscribeClock,
  subscribeRuns,
} from './runs-store'
import { getScope, getServerScope, setScope, subscribeScope } from './scope-store'
import { ScopePicker } from './scope-picker'
import {
  RESEARCH_EVIDENCE_CHARACTER_LIMIT,
  RESEARCH_EVIDENCE_SOURCE_LIMIT,
  type ResearchCapacity,
} from '@/lib/research/capacity'
import {
  getOutputStructure,
  getServerOutputStructure,
  OUTPUT_STRUCTURE_LABEL,
  setOutputStructure,
  subscribeOutputStructure,
} from './output-structure-store'

const SYSTEM_LABEL: Record<LegalSystem, string> = {
  'us-fed': 'US federal law',
  'us-state': 'US state law',
  'uk-wide': 'UK-wide / cross-system',
  'uk-ew': 'England and Wales',
  'uk-sc': 'Scotland',
  'uk-ni': 'Northern Ireland',
  'ca-fed': 'Canadian federal law',
  'ca-prov': 'Canadian provincial law',
  eu: 'European Union law',
  echr: 'European Convention system',
  unresolved: 'Unresolved',
}

// One rail, one canvas, one drawer.
//
// The gate is gone: asking runs straight through to the brief. It stops the way
// a chat stops — the send button becomes a square, or Esc. The sweep is a single
// expandable line the whole time. The authorities never enter the reading
// column; they live in a drawer that is closed until asked for.
//
// The answer has two renderings of the same research: Memo (a document you can
// send) and Findings (a list you can audit). Memo lands first.

type Stage = 'idle' | 'aligning' | 'surveying' | 'briefing' | 'done'
type AnswerView = 'memo' | 'findings'

type PendingAttachment = {
  id: string
  name: string
  mimeType: string
  size: number
}

const MAX_INLINE_QUESTION_CHARS = 120_000
const LONG_MATTER_INSTRUCTION =
  'Research and analyse the legal issues, claims, defences, remedies, procedural considerations, and material factual gaps in the attached matter statement.'

type ResearchClientProps = {
  /** Provided by the workspace shell so the single rail can get back out. */
  onExit?: () => void
  user?: { name: string; initials: string; role: string }
}

/**
 * A precondition, shown as an explanation and a next step.
 *
 * Never a raw error string: the reader is a lawyer deciding whether to trust
 * this tool, and "HTTP 503" tells them nothing about whether their research is
 * safe. Severity is tuned to what it means — a run that found nothing is not a
 * fault, it is an answer.
 */
function ProblemCard({
  problem,
  onRetry,
  onEdit,
}: {
  problem: ResearchProblem
  onRetry?: () => void
  onEdit?: () => void
}) {
  const neutral = problem.code === 'no_evidence' || problem.code === 'thin_evidence'
  return (
    <div className={`rs-problem ${neutral ? 'is-neutral' : ''} rs-card`} role={neutral ? 'status' : 'alert'}>
      <div className="rs-problem-head">
        {neutral ? (
          <Info size={15} strokeWidth={1.9} />
        ) : (
          <ShieldAlert size={15} strokeWidth={1.9} />
        )}
        <strong>{problem.title}</strong>
      </div>
      <p>{problem.detail}</p>
      {problem.remedy && <p className="rs-problem-remedy">{problem.remedy}</p>}
      {(onEdit || (problem.retryable && onRetry)) && (
        <div className="rs-problem-actions">
          {onEdit && <button className="rs-problem-edit" onClick={onEdit}>Edit message</button>}
          {problem.retryable && onRetry && (
            <button className="rs-problem-retry" onClick={onRetry}>
              <RotateCw size={13} strokeWidth={1.9} />
              Try again
            </button>
          )}
        </div>
      )}
    </div>
  )
}

/** A failure on our side, phrased the same way as a server precondition. */
function problemFromClient(e: unknown): ResearchProblem {
  const message = e instanceof Error ? e.message : ''
  return {
    code: 'unknown',
    title: 'The run could not be completed',
    detail: message || 'The request did not reach the research service.',
    remedy: 'Check your connection and ask again.',
    retryable: true,
  }
}

// Module-level so the component stays pure under the react-hooks/purity lint.
function newRecordMeta(): { id: string; at: number } {
  const at = Date.now()
  return { id: crypto.randomUUID(), at }
}

// Event-time sequencing for server upserts. Kept outside the component so the
// React purity check can distinguish it from render-time computation.
function nextRevision(): number {
  return Date.now()
}

function greetingFor(hours: number, firstName = ''): string {
  const familiarName = firstName.toLowerCase() === 'chukwuemeka' ? 'Emeka' : firstName
  const fullName = firstName.toLowerCase() === 'emeka' ? 'Chukwuemeka' : firstName
  const withName = (message: string, name = familiarName) => name ? `${message}, ${name}` : message

  if (hours < 5) return withName('Still up, night owl')
  if (hours < 12) return withName('Good morning', fullName)
  if (hours < 17) return withName('Good afternoon')
  if (hours < 21) return withName('Good evening', fullName)
  return withName('Burning the midnight oil')
}

/** Today / Yesterday / Earlier — the grouping that keeps a list legible past ten. */
function groupRuns(runs: RunRecord[], now: number): [string, RunRecord[]][] {
  const startOfToday = new Date(now).setHours(0, 0, 0, 0)
  const startOfYesterday = startOfToday - 86_400_000
  const buckets: Record<string, RunRecord[]> = { Today: [], Yesterday: [], Earlier: [] }
  for (const r of runs) {
    const key = r.at >= startOfToday ? 'Today' : r.at >= startOfYesterday ? 'Yesterday' : 'Earlier'
    buckets[key].push(r)
  }
  return (['Today', 'Yesterday', 'Earlier'] as const)
    .map((label) => [label, buckets[label]] as [string, RunRecord[]])
    .filter(([, items]) => items.length > 0)
}

const TYPE_LABEL: Record<LegalSource['type'], string> = {
  case: 'case law',
  statute: 'statutes',
  regulation: 'regulations',
}

// Typed against Jurisdiction on purpose: adding a jurisdiction should fail the
// build here rather than silently file it under the wrong heading.
const JURISDICTION_LABEL: Record<Jurisdiction, string> = {
  us: 'US',
  ca: 'Canadian',
  uk: 'UK',
  eu: 'European',
}

/** The desk, grouped the way a reader scans it: jurisdiction, then kind. */
function groupSources(sources: LegalSource[]): [string, LegalSource[]][] {
  const groups = new Map<string, LegalSource[]>()
  for (const s of sources) {
    const key = `${JURISDICTION_LABEL[s.jurisdiction] ?? s.jurisdiction.toUpperCase()} ${TYPE_LABEL[s.type]}`
    const bucket = groups.get(key)
    if (bucket) bucket.push(s)
    else groups.set(key, [s])
  }
  return [...groups.entries()]
}

/**
 * Rich + plain clipboard write. Both flavours are set explicitly so the plain
 * one keeps its [n] markers instead of flattening a superscript into the word
 * before it.
 *
 * The async Clipboard API is tried first — it is the supported path and does
 * not depend on a selection. execCommand is the fallback for browsers that
 * refuse ClipboardItem; both need a real user gesture, which a click on the
 * button supplies.
 */
async function copyRich(html: string, text: string): Promise<boolean> {
  if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
    try {
      await navigator.clipboard.write([
        new ClipboardItem({
          'text/html': new Blob([html], { type: 'text/html' }),
          'text/plain': new Blob([text], { type: 'text/plain' }),
        }),
      ])
      return true
    } catch {
      // Fall through to the legacy path.
    }
  }

  const onCopy = (e: ClipboardEvent) => {
    e.clipboardData?.setData('text/html', html)
    e.clipboardData?.setData('text/plain', text)
    e.preventDefault()
  }
  const holder = document.createElement('div')
  holder.setAttribute('contenteditable', 'true')
  holder.style.cssText = 'position:fixed;left:-9999px;top:0'
  holder.innerHTML = html
  document.body.appendChild(holder)
  const selection = getSelection()
  const range = document.createRange()
  range.selectNodeContents(holder)
  selection?.removeAllRanges()
  selection?.addRange(range)
  document.addEventListener('copy', onCopy)
  let ok = false
  try {
    ok = document.execCommand('copy')
  } catch {
    ok = false
  }
  document.removeEventListener('copy', onCopy)
  selection?.removeAllRanges()
  holder.remove()
  return ok
}

export function ResearchClient({ onExit, user }: ResearchClientProps) {
  const runs = useSyncExternalStore(subscribeRuns, getRuns, getServerRuns)
  const now = useSyncExternalStore(subscribeClock, getClock, getServerClock)
  const scope = useSyncExternalStore(subscribeScope, getScope, getServerScope)
  const outputStructure = useSyncExternalStore(
    subscribeOutputStructure,
    getOutputStructure,
    getServerOutputStructure,
  )
  const [activeId, setActiveId] = useState<string | null>(null)
  const [question, setQuestion] = useState('')
  const [questionScroll, setQuestionScroll] = useState({ visible: false, top: 0, height: 36 })
  const [stage, setStage] = useState<Stage>('idle')
  const [problem, setProblem] = useState<ResearchProblem | null>(null)
  const [providers, setProviders] = useState<ProviderStatus[]>([])
  const [capacity, setCapacity] = useState<ResearchCapacity | null>(null)
  const [capacityError, setCapacityError] = useState(false)
  const [sweepOpen, setSweepOpen] = useState(false)
  const [deskOpen, setDeskOpen] = useState(false)
  const [activeSource, setActiveSource] = useState<string | null>(null)
  const [view, setView] = useState<AnswerView>('memo')
  const [droppedOpen, setDroppedOpen] = useState(false)
  const [copied, setCopied] = useState(false)
  const [saving, setSaving] = useState(false)
  const [alignment, setAlignment] = useState<AlignmentPlan | null>(null)
  const [pendingQuestion, setPendingQuestion] = useState('')
  const [pendingInstruction, setPendingInstruction] = useState('')
  const [pendingFollowUps, setPendingFollowUps] = useState<string[]>([])
  const [pendingRecordId, setPendingRecordId] = useState<string | null>(null)
  const [pendingRecordAt, setPendingRecordAt] = useState<number | null>(null)
  const [historyLoaded, setHistoryLoaded] = useState(false)
  const [access, setAccess] = useState<'checking' | 'granted' | 'required'>('checking')
  const [accessCode, setAccessCode] = useState('')
  const [accessError, setAccessError] = useState('')
  const [attachments, setAttachments] = useState<PendingAttachment[]>([])
  const [autoMatterAttachmentId, setAutoMatterAttachmentId] = useState<string | null>(null)
  const [autoMatterSource, setAutoMatterSource] = useState('')
  const [mediaError, setMediaError] = useState('')
  const [unsavedRecord, setUnsavedRecord] = useState<RunRecord | null>(null)
  const [uploading, setUploading] = useState(false)
  const [recording, setRecording] = useState(false)
  const [transcribing, setTranscribing] = useState(false)
  const askRef = useRef<HTMLTextAreaElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const recorderRef = useRef<MediaRecorder | null>(null)
  const recordingStreamRef = useRef<MediaStream | null>(null)
  const audioChunksRef = useRef<Blob[]>([])
  const flowRef = useRef<HTMLDivElement>(null)
  const preflightFlowRef = useRef<HTMLDivElement>(null)
  const alignmentRef = useRef<HTMLElement>(null)
  const deskRef = useRef<HTMLDivElement>(null)
  const abortRef = useRef<AbortController | null>(null)
  const launchingRef = useRef(false)

  useEffect(() => {
    fetch('/api/research/providers')
      .then((r) => r.json())
      .then((d: { providers?: ProviderStatus[] }) => setProviders(d.providers ?? []))
      .catch(() => {})
  }, [])

  const loadCapacity = useCallback(async () => {
    try {
      const response = await fetch('/api/research/capacity', { cache: 'no-store' })
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      setCapacity(await response.json() as ResearchCapacity)
      setCapacityError(false)
    } catch {
      setCapacityError(true)
    }
  }, [])

  useEffect(() => {
    fetch('/api/research/access', { cache: 'no-store' })
      .then((r) => r.json())
      .then((data: { authenticated?: boolean }) =>
        setAccess(data.authenticated ? 'granted' : 'required'),
      )
      .catch(() => {
        setAccessError('Preview access could not be checked. Reload and try again.')
        setAccess('required')
      })
  }, [])

  useEffect(() => {
    if (access !== 'granted') return
    const initialCapacityTimer = window.setTimeout(() => void loadCapacity(), 0)
    const capacityTimer = window.setInterval(() => void loadCapacity(), 60_000)
    fetch('/api/research/history', { cache: 'no-store' })
      .then((response) => response.ok ? response.json() : Promise.reject(new Error(`HTTP ${response.status}`)))
      .then((data: { runs?: RunRecord[] }) => {
        const loaded = Array.isArray(data.runs) ? data.runs : []
        const merged = new Map(loaded.map((record) => [record.id, record]))
        for (const record of getRuns()) merged.set(record.id, record)
        setRuns([...merged.values()].sort((a, b) => b.at - a.at))
      })
      .catch(() => setMediaError('Saved research could not be loaded. New work will remain visible on this page.'))
      .finally(() => setHistoryLoaded(true))
    fetch('/api/research/preferences', { cache: 'no-store' })
      .then((response) => response.ok ? response.json() : Promise.reject(new Error(`HTTP ${response.status}`)))
      .then((data: { outputStructure?: OutputStructure }) => {
        if (data.outputStructure) setOutputStructure(data.outputStructure)
      })
      .catch(() => setMediaError('Your saved memo preference could not be loaded.'))
    return () => {
      window.clearTimeout(initialCapacityTimer)
      window.clearInterval(capacityTimer)
    }
  }, [access, loadCapacity])

  const active = runs.find((r) => r.id === activeId) ?? null
  const busy = stage === 'aligning' || stage === 'surveying' || stage === 'briefing'

  const updateQuestionScroll = useCallback((box: HTMLTextAreaElement) => {
    const visible = box.scrollHeight > box.clientHeight + 1
    if (!visible) {
      setQuestionScroll((current) => current.visible ? { visible: false, top: 0, height: 36 } : current)
      return
    }
    const height = Math.max(36, Math.round((box.clientHeight / box.scrollHeight) * box.clientHeight))
    const travel = Math.max(0, box.clientHeight - height)
    const top = Math.round((box.scrollTop / Math.max(1, box.scrollHeight - box.clientHeight)) * travel)
    setQuestionScroll((current) =>
      current.visible && current.top === top && current.height === height
        ? current
        : { visible: true, top, height },
    )
  }, [])

  // Grow with the matter until the CSS viewport cap is reached; only then
  // introduce an internal scrollbar. Programmatic fills (suggestions, revise,
  // new research) follow the same path as typing.
  useEffect(() => {
    const box = askRef.current
    if (!box) return
    box.style.height = 'auto'
    const computed = window.getComputedStyle(box)
    const maxHeight = Number.parseFloat(computed.maxHeight)
    const target = Number.isFinite(maxHeight)
      ? Math.min(box.scrollHeight, maxHeight)
      : box.scrollHeight
    box.style.height = `${target}px`
    box.style.overflowY = box.scrollHeight > target + 1 ? 'auto' : 'hidden'
    updateQuestionScroll(box)
  }, [question, activeId, updateQuestionScroll])
  const attachmentIds = attachments.map((item) => item.id)

  const persist = (next: RunRecord[]) => setRuns(next)

  const saveRecord = (record: RunRecord) => {
    setUnsavedRecord(null)
    void fetch('/api/research/history', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(record),
    }).then((response) => {
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
    }).catch(() => {
      setUnsavedRecord(record)
      setMediaError('This research is visible here, but is not saved to your account. Keep this page open and try again.')
    })
  }

  const changeOutputStructure = (next: OutputStructure) => {
    setOutputStructure(next)
    void fetch('/api/research/preferences', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ outputStructure: next }),
    }).then((response) => {
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
    }).catch(() => setMediaError('Your memo preference could not be saved to your account.'))
  }

  const scrollFlow = () => {
    requestAnimationFrame(() => {
      flowRef.current?.scrollTo({ top: flowRef.current.scrollHeight, behavior: 'smooth' })
    })
  }

  /** Stop where stopping already lives. Aborts the request we are waiting on. */
  const stopRun = useCallback(() => {
    abortRef.current?.abort()
    abortRef.current = null
  }, [])

  // Esc stops, exactly as the square does.
  useEffect(() => {
    if (!busy) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') stopRun()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [busy, stopRun])

  useEffect(() => {
    if (!unsavedRecord) return
    const warnBeforeLeaving = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener('beforeunload', warnBeforeLeaving)
    return () => window.removeEventListener('beforeunload', warnBeforeLeaving)
  }, [unsavedRecord])

  /**
   * A precondition is not an exception. When the server halts a run it still
   * returns the run — sweeps, sources and all — with a `problem` attached, so
   * a failed brief never throws away the free evidence that was gathered.
   */
  async function post(
    body: Record<string, unknown>,
    signal: AbortSignal,
  ): Promise<{ run?: ResearchRun; problem?: ResearchProblem }> {
    const res = await fetch('/api/research/run', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal,
    })
    const data = (await res.json()) as ResearchRun & { problem?: ResearchProblem }
    if (data.problem) {
      // Sweeps present means a real run happened and was halted, not rejected.
      return Array.isArray(data.sweeps) && data.sweeps.length > 0
        ? { run: data, problem: data.problem }
        : { problem: data.problem }
    }
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    return { run: data }
  }

  function setResearchUrl(id: string | null, mode: 'push' | 'replace' = 'push') {
    const url = new URL(window.location.href)
    if (id) url.searchParams.set('research', id)
    else url.searchParams.delete('research')
    const next = `${url.pathname}${url.search}${url.hash}`
    if (next === `${window.location.pathname}${window.location.search}${window.location.hash}`) return
    window.history[mode === 'replace' ? 'replaceState' : 'pushState']({}, '', next)
  }

  function newResearch(updateUrl = true) {
    stopRun()
    if (updateUrl) setResearchUrl(null)
    setActiveId(null)
    setStage('idle')
    setProblem(null)
    setQuestion('')
    setAlignment(null)
    setPendingQuestion('')
    setPendingInstruction('')
    setPendingFollowUps([])
    setPendingRecordId(null)
    setPendingRecordAt(null)
    setAttachments([])
    setAutoMatterAttachmentId(null)
    setAutoMatterSource('')
    setMediaError('')
    setDeskOpen(false)
    setSweepOpen(false)
    askRef.current?.focus()
  }

  async function clearResearchHistory() {
    if (
      !window.confirm(
        'Clear all research saved to your account? Download anything you need first. This cannot be undone.',
      )
    ) {
      return
    }
    try {
      const response = await fetch('/api/research/history', { method: 'DELETE' })
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      setRuns([])
      newResearch()
    } catch {
      setMediaError('Research history could not be cleared. Please try again.')
    }
  }

  /**
   * One continuous motion: survey (free) rolls straight into the brief.
   * No gate, no click. The square is the only interruption.
   */
  async function alignQuestion(q?: string, displayQuestion?: string, followUps = pendingFollowUps) {
    let instruction = (q ?? question).trim()
    if (instruction.length < 12) return
    const submittedQuestion = (displayQuestion ?? instruction).trim()
    let runAttachmentIds = attachmentIds
    if (instruction.length > MAX_INLINE_QUESTION_CHARS) {
      const longMatterSource = instruction
      const existingAutoAttachment = autoMatterAttachmentId && attachmentIds.includes(autoMatterAttachmentId)
      if (existingAutoAttachment && autoMatterSource === longMatterSource) {
        instruction = LONG_MATTER_INSTRUCTION
      } else if (attachments.length - (existingAutoAttachment ? 1 : 0) >= 4) {
        setMediaError('Remove one attachment so the long matter statement can be attached securely as a text file.')
        return
      } else {
        setMediaError('')
        try {
          const filename = `matter-statement-${new Date().toISOString().slice(0, 10)}.txt`
          const uploaded = await persistFiles([
            new File([instruction], filename, { type: 'text/plain' }),
          ])
          const replacedId = existingAutoAttachment ? autoMatterAttachmentId : null
          setAttachments((current) => [
            ...current.filter((item) => item.id !== replacedId),
            ...uploaded,
          ])
          runAttachmentIds = [
            ...attachmentIds.filter((id) => id !== replacedId),
            ...uploaded.map((item) => item.id),
          ]
          setAutoMatterAttachmentId(uploaded[0]?.id ?? null)
          setAutoMatterSource(longMatterSource)
          if (replacedId) {
            void fetch(`/api/research/attachments/${replacedId}`, { method: 'DELETE' })
          }
          instruction = LONG_MATTER_INSTRUCTION
        } catch (error) {
          setMediaError(error instanceof Error ? error.message : 'The long matter statement could not be attached.')
          return
        }
      }
    }
    setPendingQuestion(submittedQuestion)
    setPendingInstruction(instruction)
    setQuestion('')
    setAlignment(null)
    setStage('aligning')
    setProblem(null)
    const meta = pendingRecordId && pendingRecordAt
      ? { id: pendingRecordId, at: pendingRecordAt }
      : newRecordMeta()
    setPendingRecordId(meta.id)
    setPendingRecordAt(meta.at)
    setResearchUrl(meta.id)
    const pendingRecord: RunRecord = {
      ...meta,
      revision: nextRevision(),
      question: submittedQuestion,
      followUps,
      phase: 'preflight',
      outputStructure,
    }
    const pendingBase = [pendingRecord, ...runs.filter((item) => item.id !== meta.id)]
    persist(pendingBase)
    saveRecord(pendingRecord)
    const controller = new AbortController()
    abortRef.current = controller
    try {
      const response = await fetch('/api/research/align', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ instruction, jurisdictions: scope, attachmentIds: runAttachmentIds }),
        signal: controller.signal,
      })
      if (response.status === 404) {
        await ask(instruction, undefined, runAttachmentIds)
        return
      }
      const data = (await response.json()) as AlignmentResponse & { error?: string }
      if (!response.ok || !data.plan) throw new Error(data.error || `HTTP ${response.status}`)
      if (abortRef.current !== controller) return
      setAlignment(data.plan)
      const alignedRecord: RunRecord = { ...pendingRecord, revision: nextRevision(), alignment: data.plan }
      persist([alignedRecord, ...runs.filter((item) => item.id !== meta.id)])
      saveRecord(alignedRecord)
      setStage('idle')
    } catch (error) {
      if (abortRef.current !== controller) return
      if (controller.signal.aborted) {
        setProblem({
          code: 'unknown',
          title: 'Understanding stopped',
          detail: 'Your matter has not entered research.',
          remedy: 'Edit the message or try again when you are ready.',
          retryable: true,
        })
      } else {
        setProblem(problemFromClient(error))
      }
      setStage('idle')
    } finally {
      if (abortRef.current === controller) abortRef.current = null
    }
  }

  async function ask(q?: string, confirmed?: AlignmentPlan, runAttachmentIds = attachmentIds) {
    if (launchingRef.current) return
    const theQuestion = (q ?? question).trim()
    if (theQuestion.length < 12) return
    launchingRef.current = true

    const controller = new AbortController()
    abortRef.current = controller

    setProblem(null)
    setQuestion('')
    setDeskOpen(false)
    setSweepOpen(false)
    setView('memo')
    const record: RunRecord = {
      ...(pendingRecordId && pendingRecordAt
        ? { id: pendingRecordId, at: pendingRecordAt }
        : newRecordMeta()),
      question: theQuestion,
      revision: nextRevision(),
      phase: 'research',
      alignment: confirmed ?? undefined,
      outputStructure,
    }
    const existingRuns = runs.filter((item) => item.id !== record.id)
    const base = [record, ...existingRuns]
    persist(base)
    saveRecord(record)
    setActiveId(record.id)
    setStage('surveying')
    scrollFlow()

    let survey: ResearchRun | undefined
    try {
      const result = await post(
        { question: theQuestion, jurisdictions: scope, dryRun: true, alignment: confirmed, attachmentIds: runAttachmentIds, outputStructure },
        controller.signal,
      )
      survey = result.run
      if (result.problem) setProblem(result.problem)
    } catch (e) {
      if (controller.signal.aborted) {
        setStage('idle')
        setActiveId(null)
        persist([record, ...existingRuns])
      } else {
        setProblem(problemFromClient(e))
        setStage('idle')
      }
      launchingRef.current = false
      return
    }

    if (!survey) {
      setStage('idle')
      launchingRef.current = false
      return
    }

    const surveyedRecord = { ...record, revision: nextRevision(), survey }
    persist([surveyedRecord, ...existingRuns])
    saveRecord(surveyedRecord)

    if (survey.sources.length === 0) {
      setStage('done')
      launchingRef.current = false
      scrollFlow()
      return
    }

    setStage('briefing')
    scrollFlow()
    try {
      // Hand back the survey's receipt so the brief is written from the evidence
      // already gathered rather than sweeping all seven repositories again. If
      // the server no longer holds it, it simply re-gathers — same answer, and
      // only the cost differs.
      const result = await post(
        { question: theQuestion, jurisdictions: scope, runToken: survey.runToken, alignment: confirmed, attachmentIds: runAttachmentIds, outputStructure },
        controller.signal,
      )
      // Even a halted brief carries the survey back — keep the richer record.
      const brief = result.run
      if (result.problem) setProblem(result.problem)
      const completed = { ...record, revision: nextRevision(), survey, brief: brief && !result.problem ? brief : undefined }
      persist([completed, ...existingRuns])
      saveRecord(completed)
      setStage('done')
    } catch (e) {
      if (!controller.signal.aborted) setProblem(problemFromClient(e))
      setStage('done')
    }
    abortRef.current = null
    launchingRef.current = false
    void loadCapacity()
    scrollFlow()
  }

  function openRecord(id: string, updateUrl = true) {
    stopRun()
    if (updateUrl) setResearchUrl(id)
    const record = runs.find((item) => item.id === id)
    if (record && !record.survey && !record.brief) {
      setActiveId(null)
      setPendingRecordId(record.id)
      setPendingRecordAt(record.at)
      setPendingQuestion(record.question)
      setPendingInstruction(record.followUps?.length
        ? `${record.question}\n\nAdditional context from the user:\n${record.followUps.join('\n')}`
        : record.question)
      setPendingFollowUps(record.followUps ?? [])
      setAlignment(record.alignment ?? null)
      setOutputStructure(record.outputStructure ?? outputStructure)
      setStage('idle')
      setProblem(null)
      return
    }
    setActiveId(id)
    setStage('done')
    setProblem(null)
    setDeskOpen(false)
    setSweepOpen(false)
    setView('memo')
    scrollFlow()
  }

  useEffect(() => {
    if (!historyLoaded) return
    const restoreFromUrl = () => {
      const id = new URL(window.location.href).searchParams.get('research')
      if (!id) {
        if (activeId || pendingRecordId) {
          stopRun()
          setActiveId(null)
          setStage('idle')
          setProblem(null)
          setQuestion('')
          setAlignment(null)
          setPendingQuestion('')
          setPendingInstruction('')
          setPendingFollowUps([])
          setPendingRecordId(null)
          setPendingRecordAt(null)
          setAttachments([])
          setDeskOpen(false)
          setSweepOpen(false)
        }
        return
      }
      if (id === activeId || id === pendingRecordId) return
      const record = getRuns().find((item) => item.id === id)
      if (record && !record.survey && !record.brief) {
        stopRun()
        setActiveId(null)
        setPendingRecordId(record.id)
        setPendingRecordAt(record.at)
        setPendingQuestion(record.question)
        setPendingInstruction(record.followUps?.length
          ? `${record.question}\n\nAdditional context from the user:\n${record.followUps.join('\n')}`
          : record.question)
        setPendingFollowUps(record.followUps ?? [])
        setAlignment(record.alignment ?? null)
        setOutputStructure(record.outputStructure ?? outputStructure)
        setStage('idle')
        setProblem(null)
      } else if (record) {
        stopRun()
        setActiveId(record.id)
        setPendingRecordId(null)
        setPendingRecordAt(null)
        setStage('done')
        setProblem(null)
        setDeskOpen(false)
        setSweepOpen(false)
        setView('memo')
      } else {
        const url = new URL(window.location.href)
        url.searchParams.delete('research')
        window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`)
        setMediaError('That saved research is unavailable or has expired.')
      }
    }
    restoreFromUrl()
    window.addEventListener('popstate', restoreFromUrl)
    return () => window.removeEventListener('popstate', restoreFromUrl)
  }, [activeId, historyLoaded, outputStructure, pendingRecordId, runs, stopRun])

  const ready = question.trim().length >= 12 && !busy

  function submitComposer() {
    const next = question.trim()
    if (!next) return
    if (pendingQuestion && alignment) {
      const followUps = [...pendingFollowUps, next]
      const combined = `${pendingQuestion}\n\nAdditional context from the user:\n${followUps.join('\n')}`
      setPendingFollowUps(followUps)
      void alignQuestion(combined, pendingQuestion, followUps)
      return
    }
    void alignQuestion()
  }

  async function persistFiles(files: File[]): Promise<PendingAttachment[]> {
    setUploading(true)
    const form = new FormData()
    files.forEach((file) => form.append('files', file))
    try {
      const response = await fetch('/api/research/attachments', { method: 'POST', body: form })
      const data = await response.json() as { attachments?: PendingAttachment[]; error?: string }
      if (!response.ok || !data.attachments) throw new Error(data.error || 'Upload failed.')
      return data.attachments
    } finally {
      setUploading(false)
    }
  }

  function editPendingQuestion() {
    stopRun()
    setAlignment(null)
    setProblem(null)
    setQuestion(pendingQuestion)
    setPendingQuestion('')
    setPendingInstruction('')
    requestAnimationFrame(() => askRef.current?.focus())
  }

  useEffect(() => {
    if (!pendingQuestion) return
    requestAnimationFrame(() => {
      preflightFlowRef.current?.scrollTo({
        top: preflightFlowRef.current.scrollHeight,
        behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
      })
      if (alignment) alignmentRef.current?.focus({ preventScroll: true })
    })
  }, [alignment, pendingQuestion, problem, stage])

  async function uploadFiles(files: FileList | null) {
    if (!files?.length) return
    setMediaError('')
    if (attachments.length + files.length > 4) {
      setMediaError('You can attach up to 4 documents at a time.')
      return
    }
    try {
      const uploaded = await persistFiles(Array.from(files))
      setAttachments((current) => [...current, ...uploaded])
    } catch (error) {
      setMediaError(error instanceof Error ? error.message : 'Upload failed.')
    } finally {
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  async function removeAttachment(id: string) {
    setAttachments((current) => current.filter((item) => item.id !== id))
    if (autoMatterAttachmentId === id) setAutoMatterAttachmentId(null)
    if (autoMatterAttachmentId === id) setAutoMatterSource('')
    const response = await fetch(`/api/research/attachments/${id}`, { method: 'DELETE' })
    if (!response.ok && response.status !== 404) setMediaError('The document was removed here but storage cleanup failed.')
  }

  async function transcribe(blob: Blob) {
    setTranscribing(true)
    setMediaError('')
    const form = new FormData()
    form.set('audio', blob, 'voice-note.webm')
    try {
      const response = await fetch('/api/research/transcribe', { method: 'POST', body: form })
      const data = await response.json() as { text?: string; error?: string }
      if (!response.ok || !data.text) throw new Error(data.error || 'Transcription failed.')
      const combined = [question.trim(), data.text.trim()].filter(Boolean).join(' ')
      setQuestion(combined)
      askRef.current?.focus()
    } catch (error) {
      setMediaError(error instanceof Error ? error.message : 'Transcription failed.')
    } finally {
      setTranscribing(false)
    }
  }

  async function toggleRecording() {
    if (recording) {
      recorderRef.current?.stop()
      return
    }
    setMediaError('')
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setMediaError('Voice notes are not supported in this browser.')
      return
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      recordingStreamRef.current = stream
      audioChunksRef.current = []
      const preferred = MediaRecorder.isTypeSupported('audio/webm;codecs=opus') ? 'audio/webm;codecs=opus' : ''
      const recorder = new MediaRecorder(stream, preferred ? { mimeType: preferred } : undefined)
      recorderRef.current = recorder
      recorder.ondataavailable = (event) => { if (event.data.size) audioChunksRef.current.push(event.data) }
      recorder.onstop = () => {
        const blob = new Blob(audioChunksRef.current, { type: recorder.mimeType || 'audio/webm' })
        recordingStreamRef.current?.getTracks().forEach((track) => track.stop())
        recordingStreamRef.current = null
        recorderRef.current = null
        setRecording(false)
        if (blob.size) void transcribe(blob)
      }
      recorder.start()
      setRecording(true)
    } catch {
      setMediaError('Microphone access was not granted.')
    }
  }
  // The number a question can actually reach. `connected` counted repositories
  // that are reachable but withheld — Canada's three on coverage, Find Case Law
  // on licence — which advertised coverage the engine does not have.

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey && ready) {
      e.preventDefault()
      submitComposer()
    }
  }

  const shown = active?.brief ?? active?.survey ?? null
  // Substantive first, so the numbering a reader sees starts with the
  // authorities that actually carry text.
  const { substantive, thin } = splitByUsableText(shown?.sources ?? [])
  const sources = [...substantive, ...thin]
  const indexById = new Map(sources.map((s, i) => [s.id, i + 1]))
  const firstName = (user?.name ?? '').split(' ')[0]
  const groups = now === null ? [] : groupRuns(runs, now)
  const brief = active?.brief ?? null

  // Left unmemoised on purpose: the React Compiler cannot preserve a manual
  // useMemo whose dependency it believes may be mutated, and it memoises this
  // for us anyway.
  const prepared = brief?.memo ? prepareMemo(brief.memo, brief.sources) : null
  const hasMemo = (prepared?.paragraphs.length ?? 0) > 0
  const hasFindings = (brief?.findings.length ?? 0) > 0
  // A view that does not exist is never offered.
  const shownView: AnswerView = hasMemo && view === 'memo' ? 'memo' : hasFindings ? 'findings' : 'memo'

  /** Reveal an authority in the drawer, opening it if it is closed. */
  const revealSource = useCallback((id: string) => {
    setDeskOpen(true)
    setActiveSource(id)
    requestAnimationFrame(() => {
      const node = deskRef.current?.querySelector<HTMLElement>(`[data-source="${id}"]`)
      node?.scrollIntoView({ block: 'center', behavior: 'smooth' })
    })
  }, [])

  /**
   * Licence notices this run has to carry, from the sources it actually used.
   * Derived per run rather than from the provider list, so a memo never claims
   * to contain material it did not draw on.
   */
  function memoAttributions(run: ResearchRun): string[] {
    return requiredAttributions(run.sources).map((a) => a.text)
  }

  /** One description of the run, shared by the clipboard and the download. */
  function memoMeta(run: ResearchRun): string {
    const structure = run.outputStructure ?? active?.outputStructure ?? 'creac'
    return `${OUTPUT_STRUCTURE_LABEL[structure]} continuous prose — Prepared ${new Date(run.startedAt).toLocaleDateString(undefined, {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    })} — ${run.jurisdictions.map((j) => j.toUpperCase()).join(' & ')} sources, ${
      run.sources.length
    } authorities surveyed`
  }

  async function copyMemo() {
    if (!prepared || !brief) return
    const { html, text } = memoToDocument(prepared, {
      title: prepared.title || brief.question,
      meta: memoMeta(brief),
      attributions: memoAttributions(brief),
    })
    const ok = await copyRich(html, text)
    setCopied(ok)
    if (ok) window.setTimeout(() => setCopied(false), 2200)
  }

  async function downloadMemo() {
    if (!prepared || !brief || saving) return
    setSaving(true)
    try {
      // Loaded on demand — the Word writer is far too heavy for the page bundle.
      const [{ buildMemoDocx, memoFilename }] = await Promise.all([import('@getech/research/docx')])
      const title = prepared.title || brief.question
      const blob = await buildMemoDocx(prepared, {
        title,
        meta: memoMeta(brief),
        attributions: memoAttributions(brief),
      })
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = memoFilename(title, brief.startedAt)
      document.body.appendChild(link)
      link.click()
      link.remove()
      URL.revokeObjectURL(url)
    } catch (e) {
      setProblem(problemFromClient(e))
    } finally {
      setSaving(false)
    }
  }

  async function unlockPreview(e: React.FormEvent) {
    e.preventDefault()
    setAccessError('')
    const response = await fetch('/api/research/access', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: accessCode }),
    })
    const data = (await response.json()) as { authenticated?: boolean; error?: string }
    if (response.ok && data.authenticated) {
      setAccess('granted')
      setAccessCode('')
    } else {
      setAccessError(data.error || 'That access code could not be verified.')
    }
  }

  function updateAlignmentIssue(id: string, value: string) {
    setAlignment((current) =>
      current
        ? {
            ...current,
            proposedIssues: current.proposedIssues.map((issue) =>
              issue.id === id ? { ...issue, question: value } : issue,
            ),
          }
        : current,
    )
  }

  function toggleGoverningSystem(system: LegalSystem) {
    setAlignment((current) => {
      if (!current) return current
      const on = current.governingSystems.includes(system)
      const governingSystems = on
        ? current.governingSystems.filter((item) => item !== system)
        : [...current.governingSystems, system]
      return governingSystems.length > 0 ? { ...current, governingSystems } : current
    })
  }

  const courtListener = capacity?.courtlistener
  const readyDate = courtListener?.readyAt ? new Date(courtListener.readyAt) : null
  const readyIsToday = readyDate?.toDateString() === new Date().toDateString()
  const courtListenerReadyAt = readyDate
    ? readyDate.toLocaleString([], readyIsToday
      ? { hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }
      : { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' })
    : null
  const capacityCheckedAt = capacity?.checkedAt
    ? new Date(capacity.checkedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', timeZoneName: 'short' })
    : null
  if (access !== 'granted') {
    return (
      <div className="rs-access-shell">
        <form className="rs-access-card" onSubmit={unlockPreview}>
          <span className="rs-access-kicker">Private research preview</span>
          <h1 aria-live="polite">
            {access === 'checking' ? 'Checking your invitation…' : 'Enter your access code'}
          </h1>
          <p>
            This MVP is shared with invited reviewers. No developer token or OpenAI key is
            required here.
          </p>
          <p className="rs-pilot-privacy">
            Pilot safety: do not enter privileged, confidential, or personal client data.
            Your question and retrieved legal excerpts are sent to OpenAI, and search terms
            are sent to the selected public repositories.
          </p>
          {access === 'required' && (
            <>
              <label htmlFor="research-access-code">Access code</label>
              <input
                id="research-access-code"
                type="password"
                autoComplete="one-time-code"
                value={accessCode}
                onChange={(e) => setAccessCode(e.target.value)}
                autoFocus
              />
              {accessError && (
                <p className="rs-access-error" role="alert">
                  {accessError}
                </p>
              )}
              <button type="submit" disabled={!accessCode.trim()}>
                Continue to research
              </button>
            </>
          )}
        </form>
      </div>
    )
  }

  const capacityPanel = (
    <section className="rs-capacity" aria-label="Research availability">
      <div className="rs-capacity-head">
        <strong>Research availability</strong>
        <button type="button" onClick={() => void loadCapacity()} aria-label="Refresh research availability">
          <RotateCw size={12} aria-hidden="true" />
          Refresh
        </button>
      </div>
      <div className="rs-capacity-grid">
        <div>
          <span>Evidence window</span>
          <b>{RESEARCH_EVIDENCE_CHARACTER_LIMIT.toLocaleString()} source characters</b>
          <small>Up to {RESEARCH_EVIDENCE_SOURCE_LIMIT} retained authorities</small>
        </div>
        {capacity?.workspace && (
          <div>
            <span>Pilot allowance</span>
            <b>{Math.max(0, capacity.workspace.dailyLimit - capacity.workspace.usedToday)} of {capacity.workspace.dailyLimit} runs left today</b>
          </div>
        )}
        {scope.includes('us') && courtListener && (
          <div className={`rs-capacity-provider is-${courtListener.status}`}>
            <span>CourtListener · US case law</span>
            <b aria-live="polite">
              {courtListener.status === 'ready'
                ? `Ready · ${courtListener.availableForRun} requests available`
                : `Wait${courtListenerReadyAt ? ` until ${courtListenerReadyAt}` : ''}`}
            </b>
            <small>
              {courtListener.windows.map((window) => `${window.remaining}/${window.limit} left in ${window.label}`).join(' · ')}
            </small>
          </div>
        )}
      </div>
      {scope.includes('us') && courtListener && (
        <p>
          CourtListener capacity is shared and safely paced across pilot users. This snapshot{capacityCheckedAt ? ` was checked ${capacityCheckedAt}` : ''}; a full run may need about {courtListener.estimatedFullRunRequests} requests and will pause if capacity is unavailable.
        </p>
      )}
      {capacityError && !capacity && (
        <p className="is-error">The capacity service could not be reached. This is not a CourtListener limit. Refresh in a minute; if it continues, try again later.</p>
      )}
    </section>
  )

  // One composer, two homes: centred under the greeting when the canvas is
  // empty, docked at the bottom once a run is on screen. The send button is
  // also the stop button — same slot, no extra control.
  const composer = (
    <div className={`rs-composer ${busy ? 'is-busy' : ''}`}>
      <input
        ref={fileRef}
        className="rs-file-input"
        type="file"
        multiple
        accept=".pdf,.docx,.txt,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain"
        onChange={(event) => void uploadFiles(event.target.files)}
        tabIndex={-1}
        aria-hidden="true"
      />
      {attachments.length > 0 && (
        <div className="rs-attachments" aria-label="Attached documents">
          {attachments.map((item) => (
            <span className="rs-attachment" key={item.id}>
              <span title={item.name}>{item.name}</span>
              <button type="button" onClick={() => void removeAttachment(item.id)} aria-label={`Remove ${item.name}`} disabled={busy}>
                <X size={12} aria-hidden="true" />
              </button>
            </span>
          ))}
        </div>
      )}
      <div className="rs-question-wrap">
        <textarea
          ref={askRef}
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          onScroll={(e) => updateQuestionScroll(e.currentTarget)}
          onKeyDown={onKeyDown}
          placeholder={alignment ? 'Add context or correct anything' : 'Ask a question of the law'}
          rows={2}
          aria-label="Research question"
          disabled={busy}
        />
        <span
          className={`rs-question-thumb ${questionScroll.visible ? 'is-visible' : ''}`}
          style={{ height: questionScroll.height, transform: `translateY(${questionScroll.top}px)` }}
          aria-hidden="true"
        />
      </div>
      <div className="rs-composer-row">
        <button
          className="rs-tool"
          type="button"
          aria-label="Attach documents"
          disabled={busy || uploading || attachments.length >= 4}
          onClick={() => fileRef.current?.click()}
          title="Attach PDF, DOCX, or text"
        >
          <Plus size={17} strokeWidth={1.8} />
        </button>
        <ScopePicker
          scope={scope}
          providers={providers}
          onChange={setScope}
          disabled={busy}
        />
        <label className="rs-structure" title="Organisation of new continuous-prose research memos">
          <span className="sr-only">Memo organisation</span>
          <select
            value={outputStructure}
            onChange={(event) => changeOutputStructure(event.target.value as OutputStructure)}
            disabled={busy}
            aria-label="Memo organisation"
          >
            <option value="creac">CREAC memo</option>
            <option value="irac">IRAC memo</option>
          </select>
        </label>
        <span className="rs-composer-hint">
          {busy ? 'Esc to stop' : 'Enter to ask'}
        </span>
        <button
          className="rs-tool rs-tool-right"
          type="button"
          aria-label={recording ? 'Stop recording' : 'Record a voice note'}
          aria-pressed={recording}
          disabled={busy || transcribing}
          onClick={() => void toggleRecording()}
          title={recording ? 'Stop and transcribe' : 'Record a voice note'}
        >
          {recording ? <Square size={10} fill="currentColor" aria-hidden="true" /> : <Mic size={16} strokeWidth={1.8} />}
        </button>
        {busy ? (
          <button className="rs-send is-stop" onClick={stopRun} aria-label="Stop">
            <Square size={11} strokeWidth={0} fill="currentColor" />
          </button>
        ) : (
          <button
            className="rs-send"
            disabled={!ready}
            onClick={submitComposer}
            aria-label="Ask the authorities"
          >
            <ArrowUp size={16} strokeWidth={2.2} />
          </button>
        )}
      </div>
      {(uploading || transcribing || recording || mediaError) && (
        <p className={`rs-media-status ${mediaError ? 'is-error' : ''}`} role={mediaError ? 'alert' : 'status'}>
          {mediaError || (uploading ? 'Securing document…' : transcribing ? 'Transcribing voice note…' : 'Recording… tap the square to stop')}
        </p>
      )}
      <p className="rs-composer-privacy">
        Invited pilot · Do not enter privileged, confidential, or personal client data.
      </p>
    </div>
  )

  // ------------------------------------------------------------- sweep line
  const surveyRun = active?.brief ?? active?.survey ?? null
  const sweeps = (surveyRun?.sweeps ?? []).filter((s) => s.status !== 'skipped')
  const sweepLine =
    stage === 'surveying' ? (
      <div className="rs-sweepline is-live">
        <ChevronRight size={12} className="rs-caret" aria-hidden="true" />
        <span className="rs-dot running" />
        <span className="rs-sweepline-text">Reading the repositories…</span>
        <span className="rs-sweepline-meta">FREE</span>
      </div>
    ) : surveyRun && sweeps.length > 0 ? (
      <>
        <button
          className={`rs-sweepline ${sweepOpen ? 'is-open' : ''}`}
          onClick={() => setSweepOpen((v) => !v)}
          aria-expanded={sweepOpen}
        >
          <ChevronRight size={12} className="rs-caret" aria-hidden="true" />
          <span className={`rs-dot ${substantive.length > 0 ? 'ok' : 'empty'}`} />
          {/* The headline number is the one with usable text. A retrieved
              record with no text is not an authority you can rely on, and
              counting it would overstate the research. */}
          <span className="rs-sweepline-text">
            {sweeps.length} repositories swept · {substantive.length}{' '}
            {substantive.length === 1 ? 'authority' : 'authorities'}
            {brief ? ` · ${brief.verification.kept} findings verified` : ''}
          </span>
          <span className="rs-sweepline-meta">
            {(surveyRun.ms / 1000).toFixed(1)}s · FREE
          </span>
        </button>
        {sweepOpen && (
          <div className="rs-sweepdrop">
            {sweeps.map((s) => {
              const usable = usableByProvider(surveyRun.sources).get(s.provider) ?? 0
              return (
                <div key={s.provider} className="rs-sweep">
                  <span className={`rs-dot ${s.status}`} />
                  <span>{s.label}</span>
                  <span className="rs-sweep-meta">
                    {s.status === 'ok' &&
                      (usable === s.found
                        ? `${s.found} found · ${(s.ms / 1000).toFixed(1)}s`
                        : `${s.found} found, ${usable} with text · ${(s.ms / 1000).toFixed(1)}s`)}
                    {/* Only a repository that answered can say "nothing relevant". */}
                    {s.status === 'empty' && 'answered — nothing relevant'}
                    {s.status === 'partial' &&
                      `incomplete — ${s.failed} of ${s.issued} searches failed`}
                    {s.status === 'not_connected' && 'awaiting key'}
                    {/* Withheld, not searched. Never let this read as "nothing found". */}
                    {s.status === 'not_licensed' && 'not searched — licence pending'}
                    {s.status === 'error' && `did not answer — ${s.detail || 'error'}`}
                  </span>
                </div>
              )
            })}
            {thin.length > 0 && (
              <p className="rs-sweep-note">
                {thin.length} of {sources.length} retrieved records carry no usable text — listed
                on the desk, but not counted as authorities.
              </p>
            )}
          </div>
        )}
      </>
    ) : null

  return (
    <div className="rs-shell">
      {/* ---------------------------------------------------- the single rail */}
      <aside className="rs-rail">
        {onExit && (
          <button className="rs-back" onClick={onExit}>
            <ChevronLeft size={15} strokeWidth={1.9} />
            Workspace
          </button>
        )}

        <div className="rs-ctx">
          <b>Research</b>
          <span>Evidence window {RESEARCH_EVIDENCE_CHARACTER_LIMIT.toLocaleString()} characters · up to {RESEARCH_EVIDENCE_SOURCE_LIMIT} authorities</span>
        </div>

        <button className="rs-new" onClick={() => newResearch()}>
          <Plus size={16} strokeWidth={1.9} />
          New research
        </button>

        <div className="rs-list">
          {runs.length === 0 && <p className="rs-list-empty">Your research history will appear here.</p>}
          {groups.map(([label, items]) => (
            <div key={label}>
              <p className="rs-list-label">{label}</p>
              {items.map((r) => (
                <a
                  key={r.id}
                  className={`rs-thread ${r.id === activeId || r.id === pendingRecordId ? 'sel' : ''}`}
                  aria-current={r.id === activeId || r.id === pendingRecordId ? 'true' : undefined}
                  href={`/workspace?engine=legal&screen=research&research=${encodeURIComponent(r.id)}`}
                  onClick={(event) => {
                    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
                    event.preventDefault()
                    openRecord(r.id)
                  }}
                  title={r.question}
                >
                  {r.question}
                </a>
              ))}
            </div>
          ))}
        </div>

        {runs.length > 0 && (
          <div className="rs-local-history">
            <span>
              {unsavedRecord
                ? 'Not saved to your account — keep this page open'
                : 'Your 40 most recent research items are saved to your account for 7 days and available across your devices'}
            </span>
            {unsavedRecord && (
              <button type="button" onClick={() => saveRecord(unsavedRecord)}>Retry save</button>
            )}
            <button type="button" onClick={clearResearchHistory}>
              <Trash2 size={13} aria-hidden="true" />
              Clear history
            </button>
          </div>
        )}

        {user && (
          <div className="rs-me">
            <span className="rs-avatar">{user.initials}</span>
            <span>
              <strong>{user.name}</strong>
              <small>{user.role}</small>
            </span>
          </div>
        )}
      </aside>

      {/* -------------------------------------------------------- the canvas */}
      <section className="rs-canvas">
        {!active && pendingQuestion ? (
          <>
            <div className="rs-flow rs-preflight-flow" ref={preflightFlowRef}>
              <div className="rs-measure rs-preflight">
                <div className="rs-bubble">{pendingQuestion}</div>
                {pendingFollowUps.map((message, index) => (
                  <div className="rs-bubble rs-followup-bubble" key={`${index}-${message.slice(0, 24)}`}>
                    {message}
                  </div>
                ))}
                <div className="rs-live" aria-live="polite">
                  {stage === 'aligning' && 'Understanding your matter'}
                  {alignment && 'Understanding ready. Review it before starting research.'}
                </div>

                {stage === 'aligning' && (
                  <div className="rs-assistant-thinking" role="status">
                    <span className="rs-assistant-mark" aria-hidden="true">G</span>
                    <div className="rs-aligning-status">
                      <span aria-hidden="true" />
                      <div>
                        <strong>Understanding your matter…</strong>
                        <small>Identifying the issues and governing law. This can take up to a minute.</small>
                      </div>
                    </div>
                  </div>
                )}

                {problem && (
                  <div className="rs-assistant-turn">
                    <span className="rs-assistant-mark" aria-hidden="true">G</span>
                    <ProblemCard
                      problem={problem}
                      onEdit={editPendingQuestion}
                      onRetry={problem.retryable
                        ? () => void alignQuestion(pendingInstruction || pendingQuestion, pendingQuestion)
                        : undefined}
                    />
                  </div>
                )}

                {alignment && (
                  <section
                    className="rs-alignment rs-assistant-turn"
                    aria-labelledby="alignment-heading"
                    ref={alignmentRef}
                    tabIndex={-1}
                  >
                    <span className="rs-assistant-mark" aria-hidden="true">G</span>
                    <div className="rs-alignment-body">
                      <div className="rs-alignment-head">
                        <h2 id="alignment-heading">Here’s how I understand your matter</h2>
                        <p>{alignment.understanding}</p>
                      </div>
                      <p className="rs-scope-summary">
                        {alignment.governingSystems.map((system) => SYSTEM_LABEL[system]).join(' · ')}
                        {alignment.forum ? ` · ${alignment.forum}` : ''}
                        {` · ${alignment.proposedIssues.length} issues`}
                      </p>
                      {alignment.ambiguities.length > 0 && (
                        <div className="rs-alignment-gaps">
                          <b>A few details would sharpen the research</b>
                          <ul>
                            {alignment.ambiguities.slice(0, 3).map((item) => (
                              <li key={item.id}>
                                {item.question}{item.blocking ? ' — needed for a reliable conclusion' : ''}
                              </li>
                            ))}
                          </ul>
                          <small>
                            You can answer below or start now; unknowns will be stated as limitations.
                            {alignment.ambiguities.length > 3 ? ' More questions are available in the scope details.' : ''}
                          </small>
                        </div>
                      )}
                      <details className="rs-scope-details">
                        <summary>Review or edit research scope</summary>
                        <label>
                          Summary
                          <textarea
                            value={alignment.understanding}
                            onChange={(e) => setAlignment((current) => current ? { ...current, understanding: e.target.value } : current)}
                            rows={3}
                          />
                        </label>
                        <fieldset className="rs-alignment-scope">
                          <legend>Governing law</legend>
                          {[...new Set(alignment.jurisdictions.flatMap((j) => SYSTEMS_BY_JURISDICTION[j]))]
                            .filter((system) => system !== 'unresolved')
                            .map((system) => (
                              <label key={system}>
                                <input type="checkbox" checked={alignment.governingSystems.includes(system)} onChange={() => toggleGoverningSystem(system)} />
                                {SYSTEM_LABEL[system]}
                              </label>
                            ))}
                        </fieldset>
                        <label>
                          Forum or court
                          <input
                            value={alignment.forum ?? ''}
                            placeholder="For example, D. Arizona or New York Supreme Court"
                            onChange={(e) => setAlignment((current) => current ? { ...current, forum: e.target.value || undefined } : current)}
                          />
                        </label>
                        <div className="rs-alignment-issues">
                          <b>Issues to research</b>
                          {alignment.proposedIssues.map((issue, index) => (
                            <label key={issue.id}>
                              <span>{String(index + 1).padStart(2, '0')}</span>
                              <textarea rows={2} value={issue.question} onChange={(e) => updateAlignmentIssue(issue.id, e.target.value)} />
                            </label>
                          ))}
                        </div>
                        {(alignment.assumptions.length > 0 || alignment.ambiguities.length > 3) && (
                          <div className="rs-scope-notes">
                            {alignment.assumptions.length > 0 && <b>Working assumptions</b>}
                            {alignment.assumptions.map((item) => <p key={item.id}>{item.text}</p>)}
                            {alignment.ambiguities.slice(3).map((item) => <p key={item.id}>{item.question}</p>)}
                          </div>
                        )}
                      </details>
                      <div className="rs-alignment-actions">
                        <button type="button" className="rs-copybtn" onClick={editPendingQuestion}>
                          Edit original message
                        </button>
                        <div className="rs-start-research">
                          <small>
                            Uses 1 research run
                            {capacity?.workspace
                              ? ` · ${Math.max(0, capacity.workspace.dailyLimit - capacity.workspace.usedToday)} remaining today`
                              : ''}
                          </small>
                          <button
                            type="button"
                            className="rs-send rs-confirm"
                            onClick={() => ask(pendingInstruction || pendingQuestion, alignment)}
                          >
                            Start research
                          </button>
                        </div>
                      </div>
                    </div>
                  </section>
                )}
              </div>
            </div>
            <div className="rs-dock rs-preflight-dock">{composer}</div>
          </>
        ) : !active ? (
          <div className="rs-centre">
            <div className="rs-greet">
              <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                   strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                <path d="M12 3v18M4.5 7l15 10M19.5 7l-15 10" />
              </svg>
              <h1>
                {now === null ? ' ' : greetingFor(new Date(now).getHours(), firstName)}
              </h1>
            </div>

            {composer}
            {problem && (
              <ProblemCard
                problem={problem}
                onRetry={problem.retryable ? () => void alignQuestion(question) : undefined}
              />
            )}
            {capacityPanel}

          </div>
        ) : (
          <>
            {!deskOpen && sources.length > 0 && (
              <button className="rs-deskchip" onClick={() => setDeskOpen(true)}>
                <BookOpen size={13} strokeWidth={1.8} />
                The desk <b>{substantive.length}</b>
              </button>
            )}

            <div className="rs-flow" ref={flowRef}>
              <div className="rs-measure">
                <div className="rs-bubble">{active.question}</div>

                <div className="rs-live" aria-live="polite">
                  {stage === 'surveying' && 'Reading the repositories'}
                  {stage === 'briefing' && 'Drafting'}
                </div>

                {sweepLine}

                {stage === 'briefing' && (
                  <div className="rs-draft">
                    <p className="rs-draft-label">Drafting</p>
                    <div className="rs-draft-bars" aria-hidden="true">
                      <i />
                      <i />
                      <i />
                      <i />
                    </div>
                    <p className="rs-draft-note">
                      Nothing is written until every citation resolves against a source.
                    </p>
                  </div>
                )}

                {brief && (hasMemo || hasFindings) && (
                  <div className="rs-answer">
                    {brief.insufficient && brief.insufficientReason && (
                      <div className="rs-empty-brief rs-card" role="alert">
                        <strong>Coverage limitation:</strong> {brief.insufficientReason}
                      </div>
                    )}
                    <div className="rs-answer-head">
                      <b>01</b>
                      <h2>What the authorities say</h2>
                      {hasMemo && hasFindings && (
                        <div className="rs-viewsw" role="tablist" aria-label="Answer format">
                          <button
                            role="tab"
                            aria-selected={shownView === 'memo'}
                            className={shownView === 'memo' ? 'on' : ''}
                            onClick={() => setView('memo')}
                          >
                            Memo
                          </button>
                          <button
                            role="tab"
                            aria-selected={shownView === 'findings'}
                            className={shownView === 'findings' ? 'on' : ''}
                            onClick={() => setView('findings')}
                          >
                            Findings
                          </button>
                        </div>
                      )}
                    </div>

                    {/* ------------------------------------------- the memo */}
                    {shownView === 'memo' && prepared && (
                      <div className="rs-memo">
                        <h3>{prepared.title || brief.question}</h3>
                        <p className="rs-memo-structure">
                          {OUTPUT_STRUCTURE_LABEL[brief.outputStructure ?? active?.outputStructure ?? 'creac']} continuous prose
                        </p>
                        <p className="rs-memo-meta">
                          {brief.jurisdictions.map((j) => j.toUpperCase()).join(' & ')} sources ·{' '}
                          {brief.sources.length} authorities surveyed ·{' '}
                          {brief.verification.kept} findings verified
                        </p>

                        <div className="rs-memo-body">
                          {prepared.paragraphs.map((para, pi) => (
                            <p key={pi}>
                              {para.map((prop, si) => (
                                <span key={si}>
                                  {si > 0 ? ' ' : ''}
                                  {prop.text}
                                  {prop.n > 0 && (
                                    <button
                                      className="rs-fnm"
                                      onClick={() => {
                                        const node = document.getElementById(`rs-fn-${prop.n}`)
                                        node?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
                                        node?.classList.add('hit')
                                        window.setTimeout(() => node?.classList.remove('hit'), 1600)
                                      }}
                                      aria-label={`Footnote ${prop.n}`}
                                    >
                                      {prop.n}
                                    </button>
                                  )}
                                </span>
                              ))}
                            </p>
                          ))}
                        </div>

                        <div className="rs-memo-rule" />
                        <ol className="rs-fnlist">
                          {prepared.footnotes.map((note) => (
                            <li key={note.n} id={`rs-fn-${note.n}`} data-n={note.n}>
                              <span>
                                {note.items.map((item, ii) => (
                                  <span key={item.sourceId + ii}>
                                    {ii > 0 && '; '}
                                    <span
                                      className="rs-cite-jump"
                                      role="button"
                                      tabIndex={0}
                                      onClick={() => revealSource(item.sourceId)}
                                      onKeyDown={(e) => {
                                        if (e.key === 'Enter' || e.key === ' ') {
                                          e.preventDefault()
                                          revealSource(item.sourceId)
                                        }
                                      }}
                                    >
                                      {item.segments.map((seg, gi) =>
                                        seg.i ? <i key={gi}>{seg.t}</i> : <span key={gi}>{seg.t}</span>,
                                      )}
                                    </span>
                                  </span>
                                ))}
                                .
                              </span>
                            </li>
                          ))}
                        </ol>

                        <div className="rs-copyrow">
                          <button
                            className={`rs-copybtn ${copied ? 'done' : ''}`}
                            onClick={copyMemo}
                          >
                            {copied ? <Check size={14} strokeWidth={2} /> : <Copy size={14} strokeWidth={1.8} />}
                            {copied ? 'Copied — paste into Word' : 'Copy memo'}
                          </button>
                          <button className="rs-copybtn" onClick={downloadMemo} disabled={saving}>
                            <Download size={14} strokeWidth={1.8} />
                            {saving ? 'Preparing…' : 'Download .docx'}
                          </button>
                          <small>
                            The download carries real Word footnotes; the clipboard cannot.
                          </small>
                        </div>
                      </div>
                    )}

                    {/* --------------------------------------- the findings */}
                    {shownView === 'findings' && (
                      <div className="rs-findings">
                        <p className="rs-kept">
                          {brief.verification.kept} kept
                          {brief.verification.dropped.length > 0 &&
                            ` · ${brief.verification.dropped.length} discarded`}{' '}
                          · every line traceable to the desk
                        </p>
                        {brief.findings.map((f, i) => (
                          <div key={f.text} className={`rs-finding ${f.adverse ? 'adverse' : ''}`}>
                            <b>{String(i + 1).padStart(2, '0')}</b>
                            <div>
                              <p>{f.text}</p>
                              <div className="rs-cites">
                                {f.adverse && (
                                  <span className="lw-chip rust">
                                    <i />
                                    Adverse
                                  </span>
                                )}
                                {f.sourceIds.map((id) => {
                                  const n = indexById.get(id)
                                  if (!n) return null
                                  return (
                                    <button
                                      key={id}
                                      className={`rs-cite ${activeSource === id ? 'act' : ''}`}
                                      onClick={() => revealSource(id)}
                                      title="Show this authority"
                                    >
                                      {n}
                                    </button>
                                  )
                                })}
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                    {brief.verification.dropped.length > 0 && (
                      <div className="rs-disc">
                        <button
                          className={`rs-discline ${droppedOpen ? 'is-open' : ''}`}
                          onClick={() => setDroppedOpen((v) => !v)}
                          aria-expanded={droppedOpen}
                        >
                          <ChevronRight size={12} className="rs-caret" aria-hidden="true" />
                          <ShieldAlert size={13} strokeWidth={2} />I discarded{' '}
                          {brief.verification.dropped.length} draft assertion
                          {brief.verification.dropped.length === 1 ? '' : 's'} I could not source
                        </button>
                        {droppedOpen && (
                          <ul className="rs-discbody">
                            {brief.verification.dropped.map((d, i) => (
                              <li key={`${i}-${d.text.slice(0, 24)}`}>{d.reason}</li>
                            ))}
                          </ul>
                        )}
                      </div>
                    )}

                    <p className="rs-trust">
                      Research support for lawyer review — not legal advice. Verify before reliance.
                    </p>

                    {/* Licence acknowledgements, on screen as well as in the
                        exports. Conditional on what this run used — a notice
                        for material we did not draw on would be its own lie. */}
                    {requiredAttributions(brief.sources).map((a) => (
                      <p key={a.provider} className="rs-attrib">
                        {a.url ? (
                          <a href={a.url} target="_blank" rel="noreferrer noopener">
                            {a.text}
                          </a>
                        ) : (
                          a.text
                        )}
                      </p>
                    ))}

                    {/* The mandatory caveat is the final substantive text on
                        screen, exactly as it is in the exports. Nothing may
                        render after it inside the results column. */}
                    <p className="rs-caveat">{MANDATORY_CAVEAT}</p>
                  </div>
                )}

                {brief && !hasMemo && !hasFindings && (
                  <div className="rs-empty-brief rs-card">
                    {brief.insufficientReason ||
                      'The evidence does not support a responsible answer — so none is given.'}
                  </div>
                )}

                {active.survey && !brief && stage === 'done' && active.survey.sources.length === 0 && (
                  <div className="rs-empty-brief rs-card">
                    {active.survey.insufficientReason ||
                      'The connected repositories hold no authority I can responsibly put in front of you for this question.'}
                  </div>
                )}

                {problem && (
                  <ProblemCard
                    problem={problem}
                    onRetry={active ? () => ask(active.question) : undefined}
                  />
                )}
              </div>
            </div>

            <div className="rs-dock">
              <div className="rs-measure">
                {composer}
                {capacityPanel}
              </div>
            </div>
          </>
        )}
      </section>

      {/* --------------------------------------------------------- the desk */}
      {deskOpen && sources.length > 0 && (
        <aside className="rs-desk">
          <div className="rs-desk-head">
            <h3>The desk</h3>
            <span className="rs-desk-n">{substantive.length}</span>
            <button className="rs-desk-x" onClick={() => setDeskOpen(false)} aria-label="Close the desk">
              <X size={15} strokeWidth={1.9} />
            </button>
          </div>
          <div className="rs-desk-body" ref={deskRef}>
            {groupSources(substantive).map(([label, items]) => (
              <div key={label}>
                <p className="rs-desk-group">
                  {label}
                  <span>{items.length}</span>
                </p>
                {items.map((s) => (
                  <a
                    key={s.id}
                    className={`rs-desk-src ${activeSource === s.id ? 'act' : ''}`}
                    data-source={s.id}
                    href={s.url}
                    target="_blank"
                    rel="noreferrer"
                  >
                    <b>{indexById.get(s.id)}</b>
                    <span>
                      <strong>{s.title}</strong>
                      {/* Citation and date lead: they are what tells two
                          opinions of the same case apart, and a long court
                          name would push them past the truncation. */}
                      <em>{[s.citation, s.date, s.court].filter(Boolean).join(' · ')}</em>
                    </span>
                    <ArrowUpRight size={13} strokeWidth={1.6} />
                  </a>
                ))}
              </div>
            ))}

            {thin.length > 0 && (
              <div className="rs-desk-thin">
                <p className="rs-desk-group">
                  Retrieved, no usable text
                  <span>{thin.length}</span>
                </p>
                <p className="rs-desk-thin-note">
                  These matched the search but came back without the text of the decision or
                  section, so nothing was reasoned from them.
                </p>
                {thin.map((s) => (
                  <a
                    key={s.id}
                    className={`rs-desk-src ${activeSource === s.id ? 'act' : ''}`}
                    data-source={s.id}
                    href={s.url}
                    target="_blank"
                    rel="noreferrer"
                  >
                    <b>{indexById.get(s.id)}</b>
                    <span>
                      <strong>{s.title}</strong>
                      <em>{[s.citation, s.date, s.court].filter(Boolean).join(' · ')}</em>
                      {/* Provider metadata — helps a reader decide whether to
                          open this, and is never given to the model. */}
                      {s.meta?.map((note) => (
                        <span className="rs-desk-note" key={note.label}>
                          <b>{note.label}</b>
                          {note.value}
                        </span>
                      ))}
                    </span>
                    <ArrowUpRight size={13} strokeWidth={1.6} />
                  </a>
                ))}
              </div>
            )}
          </div>
        </aside>
      )}
    </div>
  )
}
