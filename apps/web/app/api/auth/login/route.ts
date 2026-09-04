import { database } from '@getech/database'
import { NextResponse } from 'next/server'
import { acceptLoginAttempt, clearLoginAttempts } from '@/lib/auth/attempts'
import { verifyPassword } from '@/lib/auth/password'
import { createSession } from '@/lib/auth/session'
import { publicOrigin, sameOrigin } from '@/lib/auth/origin'
import { clientIp, recordLoginObservation } from '@/lib/auth/observation'

export const dynamic = 'force-dynamic'

export async function POST(request: Request): Promise<Response> {
  if (process.env.PILOT_AUTH_ENABLED !== 'true') return new Response('Pilot access is unavailable.', { status: 503 })
  if (!sameOrigin(request)) return new Response('Invalid request origin.', { status: 403 })
  const key = clientIp(request) ?? 'unknown'
  if (!acceptLoginAttempt(key)) return new Response('Too many attempts. Try again later.', { status: 429, headers: { 'Retry-After': '900' } })
  const form = await request.formData()
  const username = String(form.get('username') ?? '').trim().toLowerCase()
  const password = String(form.get('password') ?? '')
  if (!username || username.length > 64 || !password || password.length > 256) return NextResponse.redirect(new URL('/login?error=1', publicOrigin(request)), 303)
  const result = await database().query(
    `select u.id, u.password_hash
       from pilot_users u join pilot_workspaces w on w.id = u.workspace_id
      where lower(u.username) = $1 and u.status = 'active' and w.status in ('trial', 'active')
        and (w.trial_ends_at is null or w.trial_ends_at > now()) limit 1`,
    [username],
  )
  const user = result.rows[0]
  if (!user || !(await verifyPassword(password, user.password_hash))) {
    await database().query(`insert into pilot_audit_events (event_type, outcome, metadata) values ('auth.login', 'denied', jsonb_build_object('username_hash', encode(digest($1, 'sha256'), 'hex')))`, [username])
    return NextResponse.redirect(new URL('/login?error=1', publicOrigin(request)), 303)
  }
  await createSession(user.id)
  clearLoginAttempts(key)
  await database().query(`update pilot_users set last_login_at = now() where id = $1`, [user.id])
  await database().query(`insert into pilot_audit_events (workspace_id, user_id, event_type, outcome) select workspace_id, id, 'auth.login', 'allowed' from pilot_users where id = $1`, [user.id])
  try {
    await recordLoginObservation(user.id, request)
  } catch (error) {
    // Authentication must stay available if optional observation enrichment or
    // its retention table is unavailable. Log no IP or user-agent here.
    console.error('Login observation was not recorded', error instanceof Error ? error.message : 'unknown error')
    // The worker's existing heartbeat turns recent failed audit events into an
    // operator-visible fingerprint. Do not let even this diagnostic break a
    // successful login when the database itself is unavailable.
    void database().query(
      `insert into pilot_audit_events (workspace_id, user_id, event_type, outcome, metadata)
       select workspace_id, id, 'auth.login_observation', 'failed', '{"code":"LOGIN_OBSERVATION_UNAVAILABLE"}'::jsonb
         from pilot_users where id = $1`,
      [user.id],
    ).catch(() => undefined)
  }
  return NextResponse.redirect(new URL('/workspace?engine=legal', publicOrigin(request)), 303)
}
