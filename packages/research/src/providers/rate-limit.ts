/** `label` names the window in the exhaustion message a lawyer ends up reading. */
export type RollingWindow = { max: number; windowMs: number; label?: string }

/**
 * Thrown when a slot is further away than the caller is willing to wait. Named
 * so the shared-budget path can tell "we are over budget" apart from "the
 * database did not answer" — the first must propagate, the second must fall
 * back. Getting that backwards would silently disable the limit.
 */
export const RATE_BUDGET_EXHAUSTED = 'RateBudgetExhausted'

/**
 * "about 4 minutes" / "about 7 hours".
 *
 * Deliberately coarse. The only decision this number informs is whether to wait
 * for it or come back later, and a to-the-second figure invites a reader to
 * treat a rolling estimate as a promise.
 */
export function humanWait(ms: number): string {
  const minutes = Math.ceil(ms / 60_000)
  if (minutes < 90) return `about ${minutes} minute${minutes === 1 ? '' : 's'}`
  const hours = Math.round(minutes / 60)
  return `about ${hours} hour${hours === 1 ? '' : 's'}`
}

function budgetExhausted(window: RollingWindow | undefined, waitMs: number): Error {
  const cap = window?.label
    ? `our ${window.label} cap (${window.max} requests)`
    : 'our local request budget'
  const error = new Error(`CourtListener is paused: ${cap} is spent. It frees up in ${humanWait(waitMs)}.`)
  error.name = RATE_BUDGET_EXHAUSTED
  return error
}

function abortError(): Error {
  const error = new Error('aborted')
  error.name = 'AbortError'
  return error
}

export function waitWithAbort(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) return Promise.reject(abortError())
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer)
      reject(abortError())
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

/**
 * How long until a request may start, and which window is holding it up.
 *
 * Pure, and the single definition of the window arithmetic: the in-process and
 * cross-process limiters both call this rather than each implementing the rule,
 * so a shared budget can never drift from a local one. `starts` must be in
 * ascending time order and share a clock with `nowMs`.
 *
 * Reporting the BINDING window, not just the delay, is what lets the caller say
 * "the hourly cap frees up in 20 minutes" rather than "try again later" — a
 * different instruction to the person waiting.
 */
export function nextSlot(
  starts: readonly number[],
  nowMs: number,
  windows: readonly RollingWindow[],
): { waitMs: number; binding?: RollingWindow } {
  let waitMs = 0
  let binding: RollingWindow | undefined
  for (const window of windows) {
    const inside = starts.filter((started) => started > nowMs - window.windowMs)
    const windowWait = inside.length >= window.max
      ? inside[inside.length - window.max] + window.windowMs - nowMs
      : 0
    if (windowWait > waitMs) {
      waitMs = windowWait
      binding = window
    }
  }
  return { waitMs, binding }
}

/**
 * A budget shared with every other process using the same account.
 *
 * `claim` must serialize against all other callers for the whole of `decide`,
 * and must record the reservation before releasing when `decide` grants one.
 * Anything less and two processes read the same count and both proceed.
 */
export type SharedBudget = {
  claim<T>(
    horizonMs: number,
    decide: (nowMs: number, starts: readonly number[]) => { granted: boolean; value: T },
  ): Promise<T>
}

/**
 * A rolling-window reservation queue. It limits starts, not completions, so slow
 * repository responses do not unnecessarily serialize otherwise independent
 * calls.
 *
 * `shared` is resolved per call rather than held, so an environment that gains
 * or loses a database does not need a restart, and so importing this module
 * never opens a connection. When it is absent or unreachable the limiter falls
 * back to counting in this process alone — see `reserve`.
 */
export function createRollingWindowLimiter(
  windows: readonly RollingWindow[],
  maxWaitMs: number,
  shared?: () => SharedBudget | undefined,
  allowLocalFallback: () => boolean = () => true,
) {
  const starts: number[] = []
  const horizonMs = Math.max(...windows.map((window) => window.windowMs), 0)
  let queue: Promise<void> = Promise.resolve()
  let warnedAboutFallback = false

  function localAttempt(): { waitMs: number; binding?: RollingWindow } {
    const now = Date.now()
    while (starts.length > 0 && starts[0] <= now - horizonMs) starts.shift()
    const slot = nextSlot(starts, now, windows)
    if (slot.waitMs <= 0) starts.push(now)
    return slot
  }

  async function sharedAttempt(budget: SharedBudget) {
    return budget.claim(horizonMs, (nowMs, recorded) => {
      const slot = nextSlot(recorded, nowMs, windows)
      return { granted: slot.waitMs <= 0, value: slot }
    })
  }

  /**
   * Falling back is a deliberate choice, not an oversight. A database blip must
   * not take out case-law search entirely, and counting in one process is
   * exactly the behaviour this system had before the shared budget existed —
   * degraded, never worse. Over-budget and cancellation are NOT database
   * failures and must not land here.
   */
  function shouldFallBack(err: unknown): boolean {
    const name = err instanceof Error ? err.name : ''
    return name !== RATE_BUDGET_EXHAUSTED && name !== 'AbortError'
  }

  async function reserve(signal?: AbortSignal): Promise<void> {
    // Serialized even on the shared path: concurrent claims would each hold a
    // pooled connection while blocked on the same advisory lock, and the pool is
    // sized for queries, not for waiting.
    const task = queue.then(async () => {
      let budget = shared?.()
      while (true) {
        if (signal?.aborted) throw abortError()

        let slot: { waitMs: number; binding?: RollingWindow }
        if (budget) {
          try {
            slot = await sharedAttempt(budget)
          } catch (err) {
            if (!shouldFallBack(err)) throw err
            // An authenticated provider quota is account-wide. If several
            // production processes each fall back to a fresh local counter,
            // they can collectively exceed that quota while all believing
            // they are safe. Callers with shared credentials therefore fail
            // visibly when coordination is unavailable.
            if (!allowLocalFallback()) throw err
            if (!warnedAboutFallback) {
              warnedAboutFallback = true
              console.warn(
                '[rate-limit] shared request budget unreachable; counting in this process only. ' +
                  'The account ceiling is no longer coordinated across processes.',
                err,
              )
            }
            budget = undefined
            continue
          }
        } else {
          slot = localAttempt()
        }

        if (slot.waitMs <= 0) return
        if (slot.waitMs > maxWaitMs) throw budgetExhausted(slot.binding, slot.waitMs)
        await waitWithAbort(slot.waitMs, signal)
      }
    })
    queue = task.catch(() => undefined)
    return task
  }

  return { reserve }
}
