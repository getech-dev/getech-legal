import 'server-only'
import { createHash, randomBytes } from 'node:crypto'
import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import { database } from '@getech/database'
import { PILOT_COOKIE } from './constants'

export { PILOT_COOKIE } from './constants'

export type PilotSession = {
  sessionId: string
  userId: string
  username: string
  displayName: string
  role: 'owner' | 'member'
  workspaceId: string
  workspaceSlug: string
  storageSlug: string
  workspaceName: string
  legalEnabled: boolean
  adminEnabled: boolean
  dailyResearchLimit: number
}

function tokenHash(token: string): string {
  return createHash('sha256').update(token).digest('hex')
}

/** Seven days. A lawyer working a matter over a week should not meet a login. */
const DEFAULT_SESSION_HOURS = 24 * 7
/**
 * Thirty days, and the ceiling exists on purpose.
 *
 * The old ceiling was 24 hours, so PILOT_SESSION_HOURS=168 silently became 24
 * and the setting looked applied while nothing changed. A cap that quietly
 * overrides configuration is worse than a lower cap that refuses it, so this
 * one is far enough above the default to be a real backstop rather than a
 * surprise — a session is still a bearer credential and must expire.
 */
const MAX_SESSION_HOURS = 24 * 30

function sessionHours(): number {
  const configured = Number(process.env.PILOT_SESSION_HOURS ?? DEFAULT_SESSION_HOURS)
  return Number.isFinite(configured)
    ? Math.min(MAX_SESSION_HOURS, Math.max(1, configured))
    : DEFAULT_SESSION_HOURS
}

export async function createSession(userId: string): Promise<void> {
  const token = randomBytes(32).toString('base64url')
  const maxAge = sessionHours() * 60 * 60
  await database().query(
    `insert into pilot_sessions (user_id, token_hash, expires_at)
     values ($1, $2, now() + ($3 * interval '1 second'))`,
    [userId, tokenHash(token), maxAge],
  )
  const store = await cookies()
  store.set(PILOT_COOKIE, token, {
    httpOnly: true,
    sameSite: 'strict',
    // The __Host- prefix requires Secure, so this cannot follow NODE_ENV: without
    // it the browser rejects the cookie outright and dev login loops back to
    // /login. http://localhost is a trustworthy origin, so Secure is honoured there.
    secure: true,
    path: '/',
    maxAge,
    priority: 'high',
  })
}

export async function readSession(): Promise<PilotSession | null> {
  if (process.env.PILOT_AUTH_ENABLED !== 'true') return null
  const token = (await cookies()).get(PILOT_COOKIE)?.value
  if (!token) return null
  const result = await database().query(
    `select s.id as session_id, u.id as user_id, u.username, u.display_name, u.role,
            w.id as workspace_id, w.slug as workspace_slug, w.storage_slug, w.display_name as workspace_name,
            w.module_legal, w.module_admin, w.daily_research_limit
       from pilot_sessions s
       join pilot_users u on u.id = s.user_id
       join pilot_workspaces w on w.id = u.workspace_id
      where s.token_hash = $1 and s.revoked_at is null and s.expires_at > now()
        and u.status = 'active' and w.status in ('trial', 'active')
        and (w.trial_ends_at is null or w.trial_ends_at > now())
      limit 1`,
    [tokenHash(token)],
  )
  const row = result.rows[0]
  if (!row) return null
  void database().query(`update pilot_sessions set last_seen_at = now() where id = $1`, [row.session_id]).catch(() => undefined)
  return {
    sessionId: row.session_id,
    userId: row.user_id,
    username: row.username,
    displayName: row.display_name,
    role: row.role,
    workspaceId: row.workspace_id,
    workspaceSlug: row.workspace_slug,
    storageSlug: row.storage_slug,
    workspaceName: row.workspace_name,
    legalEnabled: row.module_legal,
    adminEnabled: row.module_admin,
    dailyResearchLimit: row.daily_research_limit,
  }
}

export async function requireSession(): Promise<PilotSession> {
  const session = await readSession()
  if (!session) redirect('/login')
  return session
}

export async function requireApiSession(): Promise<PilotSession | Response> {
  const session = await readSession()
  if (!session) return Response.json({ error: 'Sign in to continue.' }, { status: 401 })
  return session
}

export async function deleteSession(): Promise<void> {
  const store = await cookies()
  const token = store.get(PILOT_COOKIE)?.value
  if (token) await database().query(`update pilot_sessions set revoked_at = now() where token_hash = $1`, [tokenHash(token)])
  store.set(PILOT_COOKIE, '', { httpOnly: true, sameSite: 'strict', secure: true, path: '/', maxAge: 0 })
}
