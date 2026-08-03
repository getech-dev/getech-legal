type Attempt = { count: number; resetAt: number }
const attempts = new Map<string, Attempt>()

export function acceptLoginAttempt(key: string, now = Date.now()): boolean {
  const current = attempts.get(key)
  if (!current || current.resetAt <= now) {
    attempts.set(key, { count: 1, resetAt: now + 15 * 60_000 })
    return true
  }
  current.count += 1
  return current.count <= 5
}

export function clearLoginAttempts(key: string): void {
  attempts.delete(key)
}
