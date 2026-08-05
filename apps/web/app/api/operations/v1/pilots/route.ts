import { randomBytes } from 'node:crypto'
import { database } from '@getech/database'
import { hashPassword } from '@/lib/auth/password'
import { verifyOperationsSignature } from '@/lib/operations/signature'

export const dynamic = 'force-dynamic'

type ProvisionPilot = {
  workspaceName: string
  workspaceSlug: string
  storageSlug: string
  username: string
  displayName: string
  role: 'owner' | 'member'
  legalEnabled: boolean
  adminEnabled: boolean
  dailyResearchLimit: number
  trialEndsAt: string
  invitationTokenHash: string
  invitationExpiresAt: string
}

const slug = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const username = /^[a-z0-9][a-z0-9._-]{2,63}$/
const tokenHash = /^[a-f0-9]{64}$/

function valid(input: unknown): input is ProvisionPilot {
  if (!input || typeof input !== 'object') return false
  const value = input as Record<string, unknown>
  const trial = Date.parse(String(value.trialEndsAt || ''))
  const invite = Date.parse(String(value.invitationExpiresAt || ''))
  return typeof value.workspaceName === 'string' && value.workspaceName.trim().length >= 2 && value.workspaceName.length <= 120
    && typeof value.workspaceSlug === 'string' && value.workspaceSlug.length <= 80 && slug.test(value.workspaceSlug)
    && typeof value.storageSlug === 'string' && value.storageSlug.length <= 80 && slug.test(value.storageSlug)
    && typeof value.username === 'string' && username.test(value.username)
    && typeof value.displayName === 'string' && value.displayName.trim().length >= 2 && value.displayName.length <= 120
    && (value.role === 'owner' || value.role === 'member')
    && typeof value.legalEnabled === 'boolean' && typeof value.adminEnabled === 'boolean'
    && Number.isInteger(value.dailyResearchLimit) && Number(value.dailyResearchLimit) >= 0 && Number(value.dailyResearchLimit) <= 1000
    && Number.isFinite(trial) && trial > Date.now() && Number.isFinite(invite) && invite > Date.now() && invite <= Date.now() + 8 * 86_400_000
    && typeof value.invitationTokenHash === 'string' && tokenHash.test(value.invitationTokenHash)
}

export async function POST(request: Request): Promise<Response> {
  const raw = await request.text()
  if (Buffer.byteLength(raw) > 16_384) return Response.json({ error: 'Payload too large.' }, { status: 413 })
  const auth = verifyOperationsSignature({
    method: request.method,
    path: new URL(request.url).pathname,
    rawBody: raw,
    timestamp: request.headers.get('x-getech-timestamp'),
    nonce: request.headers.get('x-getech-nonce'),
    signature: request.headers.get('x-getech-signature'),
  })
  if (!auth.ok) return Response.json({ error: auth.error }, { status: auth.status })
  let input: unknown
  try { input = JSON.parse(raw) } catch { return Response.json({ error: 'Invalid request.' }, { status: 400 }) }
  if (!valid(input)) return Response.json({ error: 'Invalid request.' }, { status: 400 })

  const client = await database().connect()
  try {
    await client.query('begin')
    const nonce = await client.query(
      `insert into pilot_operation_nonces (nonce, expires_at) values ($1,$2) on conflict do nothing returning nonce`,
      [auth.nonce, auth.expiresAt],
    )
    if (!nonce.rowCount) { await client.query('rollback'); return Response.json({ error: 'Request already used.' }, { status: 409 }) }
    await client.query(`delete from pilot_operation_nonces where expires_at < now() - interval '1 hour'`)

    const workspace = await client.query(
      `insert into pilot_workspaces
        (slug, storage_slug, display_name, status, module_legal, module_admin, daily_research_limit, trial_ends_at)
       values ($1,$2,$3,'trial',$4,$5,$6,$7)
       on conflict (slug) do update set
         display_name=excluded.display_name, module_legal=excluded.module_legal,
         module_admin=excluded.module_admin, daily_research_limit=excluded.daily_research_limit,
         trial_ends_at=excluded.trial_ends_at, updated_at=now()
       where pilot_workspaces.storage_slug=excluded.storage_slug
       returning id`,
      [input.workspaceSlug, input.storageSlug, input.workspaceName.trim(), input.legalEnabled, input.adminEnabled, input.dailyResearchLimit, input.trialEndsAt],
    )
    if (!workspace.rowCount) throw new Error('WORKSPACE_CONFLICT')
    const existing = await client.query(
      `select id,status,workspace_id from pilot_users where lower(username)=lower($1) for update`,
      [input.username],
    )
    if (existing.rowCount && (existing.rows[0].status !== 'invited' || existing.rows[0].workspace_id !== workspace.rows[0].id)) throw new Error('USER_CONFLICT')
    const unusable = await hashPassword(randomBytes(32).toString('base64url'))
    const user = existing.rowCount
      ? await client.query(`update pilot_users set display_name=$2, role=$3, password_hash=$4 where id=$1 returning id`, [existing.rows[0].id, input.displayName.trim(), input.role, unusable])
      : await client.query(
          `insert into pilot_users (workspace_id,username,display_name,role,password_hash,status)
           values ($1,lower($2),$3,$4,$5,'invited') returning id`,
          [workspace.rows[0].id, input.username, input.displayName.trim(), input.role, unusable],
        )
    await client.query(`update pilot_invitations set revoked_at=now() where user_id=$1 and accepted_at is null and revoked_at is null`, [user.rows[0].id])
    const invitation = await client.query(
      `insert into pilot_invitations (workspace_id,user_id,token_hash,expires_at) values ($1,$2,$3,$4) returning id,expires_at`,
      [workspace.rows[0].id, user.rows[0].id, input.invitationTokenHash, input.invitationExpiresAt],
    )
    await client.query(
      `insert into pilot_audit_events (workspace_id,user_id,event_type,outcome,metadata)
       values ($1,$2,'pilot.invited','allowed',jsonb_build_object('invitation_id',$3::text))`,
      [workspace.rows[0].id, user.rows[0].id, invitation.rows[0].id],
    )
    await client.query('commit')
    return Response.json({ workspaceId: workspace.rows[0].id, userId: user.rows[0].id, invitationId: invitation.rows[0].id, expiresAt: invitation.rows[0].expires_at }, { status: 201 })
  } catch (error) {
    await client.query('rollback')
    const code = error instanceof Error ? error.message : ''
    if (code === 'WORKSPACE_CONFLICT' || code === 'USER_CONFLICT') return Response.json({ error: 'Workspace or username already belongs to another account.' }, { status: 409 })
    console.error('pilot provisioning failed')
    return Response.json({ error: 'Provisioning failed.' }, { status: 500 })
  } finally { client.release() }
}
