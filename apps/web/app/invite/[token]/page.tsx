import { database } from '@getech/database'
import { invitationTokenHash, validInvitationToken } from '@/lib/auth/invitations'
import '../../login/login.css'

export const dynamic = 'force-dynamic'

export default async function InvitePage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ error?: string }> }) {
  const { token } = await params
  const { error } = await searchParams
  const invitation = validInvitationToken(token) ? await database().query(
    `select u.display_name,w.display_name workspace_name,i.expires_at
       from pilot_invitations i join pilot_users u on u.id=i.user_id join pilot_workspaces w on w.id=i.workspace_id
      where i.token_hash=$1 and i.accepted_at is null and i.revoked_at is null and i.expires_at>now() and u.status='invited' limit 1`,
    [invitationTokenHash(token)],
  ) : { rows: [] }
  const row = invitation.rows[0]
  return <main className="pilot-login"><section className="pilot-card">
    <p className="eyebrow">Getech Legal invitation</p>
    {row ? <>
      <h1>Welcome, {row.display_name}.</h1>
      <p>Create your password to enter {row.workspace_name}. This link works once and expires {new Date(row.expires_at).toLocaleString('en', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' })} UTC.</p>
      {error ? <p role="alert" className="pilot-error">Use at least 12 characters and make both password fields match.</p> : null}
      <form action="/api/auth/invite" method="post">
        <input type="hidden" name="token" value={token} />
        <label htmlFor="password">Password</label><input id="password" name="password" type="password" minLength={12} maxLength={256} autoComplete="new-password" required />
        <label htmlFor="confirm">Confirm password</label><input id="confirm" name="confirm" type="password" minLength={12} maxLength={256} autoComplete="new-password" required />
        <button type="submit">Activate account</button>
      </form>
    </> : <><h1>This invitation is unavailable.</h1><p>It may have expired or already been used. Ask Getech for a new invitation.</p><a href="/login">Go to sign in</a></>}
  </section></main>
}
