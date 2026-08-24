import { database } from '@getech/database'
import { NextResponse } from 'next/server'
import { hashPassword } from '@/lib/auth/password'
import { invitationTokenHash, validInvitationToken } from '@/lib/auth/invitations'
import { publicOrigin, sameOrigin } from '@/lib/auth/origin'

export const dynamic = 'force-dynamic'

export async function POST(request: Request): Promise<Response> {
  if (!sameOrigin(request)) return new Response('Invalid request origin.', { status: 403 })
  const form = await request.formData()
  const token = String(form.get('token') || '')
  const password = String(form.get('password') || '')
  const confirm = String(form.get('confirm') || '')
  const fallback = validInvitationToken(token) ? `/invite/${token}?error=1` : '/login'
  if (!validInvitationToken(token) || password.length < 12 || password.length > 256 || password !== confirm) return NextResponse.redirect(new URL(fallback, publicOrigin(request)), 303)
  const client = await database().connect()
  try {
    await client.query('begin')
    const invite = await client.query(
      `select i.id,i.workspace_id,i.user_id from pilot_invitations i join pilot_users u on u.id=i.user_id
        where i.token_hash=$1 and i.accepted_at is null and i.revoked_at is null and i.expires_at>now() and u.status='invited' for update of i,u`,
      [invitationTokenHash(token)],
    )
    if (!invite.rowCount) { await client.query('rollback'); return NextResponse.redirect(new URL('/login?invite=unavailable', publicOrigin(request)), 303) }
    const row = invite.rows[0]
    const passwordHash = await hashPassword(password)
    await client.query(`update pilot_users set password_hash=$2,status='active' where id=$1 and status='invited'`, [row.user_id, passwordHash])
    await client.query(`update pilot_invitations set accepted_at=now() where id=$1`, [row.id])
    await client.query(
      `insert into pilot_audit_events (workspace_id,user_id,event_type,outcome,metadata) values ($1,$2,'pilot.invitation.accepted','allowed','{}')`,
      [row.workspace_id, row.user_id],
    )
    await client.query('commit')
    return NextResponse.redirect(new URL('/login?invite=accepted', publicOrigin(request)), 303)
  } catch {
    await client.query('rollback')
    return new Response('Invitation activation failed.', { status: 500 })
  } finally { client.release() }
}
