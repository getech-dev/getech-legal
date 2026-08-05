import 'server-only'
import { createHash, createHmac, timingSafeEqual } from 'node:crypto'

const NONCE = /^[A-Za-z0-9_-]{32,128}$/
const SIGNATURE = /^[a-f0-9]{64}$/

function safeEqualHex(left: string, right: string): boolean {
  if (!SIGNATURE.test(left) || !SIGNATURE.test(right)) return false
  return timingSafeEqual(Buffer.from(left, 'hex'), Buffer.from(right, 'hex'))
}

export function verifyOperationsSignature(input: {
  method: string
  path: string
  rawBody: string
  timestamp: string | null
  nonce: string | null
  signature: string | null
  now?: number
}): { ok: true; nonce: string; expiresAt: Date } | { ok: false; status: number; error: string } {
  const secret = process.env.ADMIN_PROVISIONING_SECRET
  if (!secret || secret.length < 32) return { ok: false, status: 503, error: 'Provisioning unavailable.' }
  if (!input.timestamp || !input.nonce || !input.signature || !NONCE.test(input.nonce)) return { ok: false, status: 401, error: 'Invalid signature.' }
  const timestampMs = Date.parse(input.timestamp)
  const now = input.now ?? Date.now()
  if (!Number.isFinite(timestampMs) || Math.abs(now - timestampMs) > 5 * 60_000) return { ok: false, status: 401, error: 'Invalid signature.' }
  const digest = createHash('sha256').update(input.rawBody).digest('hex')
  const canonical = [input.method.toUpperCase(), input.path, input.timestamp, input.nonce, digest].join('\n')
  const expected = createHmac('sha256', secret).update(canonical).digest('hex')
  if (!safeEqualHex(expected, input.signature)) return { ok: false, status: 401, error: 'Invalid signature.' }
  return { ok: true, nonce: input.nonce, expiresAt: new Date(timestampMs + 5 * 60_000) }
}
