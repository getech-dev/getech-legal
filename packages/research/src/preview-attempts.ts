const ATTEMPT_WINDOW_MS = 15 * 60_000;
const MAX_IP_ATTEMPTS = 6;
const MAX_GLOBAL_ATTEMPTS = 100;

const attempts = new Map<string, number[]>();
let globalAttempts: number[] = [];

export function acceptPreviewAttempt(key: string, now = Date.now()): boolean {
  globalAttempts = globalAttempts.filter((time) => now - time < ATTEMPT_WINDOW_MS);
  const own = (attempts.get(key) ?? []).filter((time) => now - time < ATTEMPT_WINDOW_MS);
  if (own.length >= MAX_IP_ATTEMPTS || globalAttempts.length >= MAX_GLOBAL_ATTEMPTS) return false;
  own.push(now);
  globalAttempts.push(now);
  attempts.set(key, own);
  return true;
}

export function resetPreviewAttempts(): void {
  attempts.clear();
  globalAttempts = [];
}
