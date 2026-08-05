type RollingWindow = { max: number; windowMs: number }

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
 * A process-wide rolling-window reservation queue. It limits starts, not
 * completions, so slow repository responses do not unnecessarily serialize
 * otherwise independent calls.
 */
export function createRollingWindowLimiter(windows: readonly RollingWindow[], maxWaitMs: number) {
  const starts: number[] = []
  let queue: Promise<void> = Promise.resolve()

  async function reserve(signal?: AbortSignal): Promise<void> {
    const task = queue.then(async () => {
      while (true) {
        if (signal?.aborted) throw abortError()
        const now = Date.now()
        const longest = Math.max(...windows.map((window) => window.windowMs), 0)
        while (starts.length > 0 && starts[0] <= now - longest) starts.shift()

        const wait = Math.max(0, ...windows.map((window) => {
          const inside = starts.filter((started) => started > now - window.windowMs)
          return inside.length >= window.max ? inside[inside.length - window.max] + window.windowMs - now : 0
        }))
        if (wait <= 0) {
          starts.push(now)
          return
        }
        if (wait > maxWaitMs) throw new Error('CourtListener local rate budget is exhausted; retry later.')
        await waitWithAbort(wait, signal)
      }
    })
    queue = task.catch(() => undefined)
    return task
  }

  return { reserve }
}
