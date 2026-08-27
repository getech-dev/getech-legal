// Provisions a pilot the way the admin app does in production: a signed POST to
// /api/operations/v1/pilots, then the invitation link the invitee uses to set
// their own password. Unlike create-pilot-user.mjs this never touches the
// database directly, so it exercises the real signature, nonce, workspace and
// invitation paths.
//
// Required: ADMIN_PROVISIONING_SECRET (must match the running server's).
// Optional: BASE_URL, PILOT_USERNAME, PILOT_DISPLAY_NAME, PILOT_WORKSPACE_NAME,
//           PILOT_WORKSPACE_SLUG, PILOT_STORAGE_SLUG, PILOT_ROLE,
//           PILOT_DAILY_RESEARCH_LIMIT, PILOT_PASSWORD (auto-accepts the invite).

import { createHash, createHmac, randomBytes } from 'node:crypto'

const secret = process.env.ADMIN_PROVISIONING_SECRET
if (!secret || secret.length < 32) throw new Error('ADMIN_PROVISIONING_SECRET is required (32+ characters)')

const baseUrl = (process.env.BASE_URL || 'http://localhost:3002').replace(/\/$/, '')
const path = '/api/operations/v1/pilots'
const slug = process.env.PILOT_WORKSPACE_SLUG || 'local-pilot'

const body = {
  workspaceName: process.env.PILOT_WORKSPACE_NAME || 'Local pilot workspace',
  workspaceSlug: slug,
  storageSlug: process.env.PILOT_STORAGE_SLUG || slug,
  username: process.env.PILOT_USERNAME || 'pilot',
  displayName: process.env.PILOT_DISPLAY_NAME || 'Local Pilot',
  role: process.env.PILOT_ROLE === 'member' ? 'member' : 'owner',
  legalEnabled: true,
  adminEnabled: false,
  dailyResearchLimit: Number(process.env.PILOT_DAILY_RESEARCH_LIMIT || 10),
  trialEndsAt: new Date(Date.now() + 30 * 86_400_000).toISOString(),
  // The admin generates the token, keeps it for the invite link, and sends only
  // its hash. The server never sees the raw token until the invitee submits it.
  invitationTokenHash: '',
  invitationExpiresAt: new Date(Date.now() + 7 * 86_400_000).toISOString(),
}

const inviteToken = randomBytes(32).toString('base64url') // 43 chars, matches validInvitationToken
body.invitationTokenHash = createHash('sha256').update(inviteToken).digest('hex')

const raw = JSON.stringify(body)
const timestamp = new Date().toISOString()
const nonce = randomBytes(24).toString('base64url')
const digest = createHash('sha256').update(raw).digest('hex')
const canonical = ['POST', path, timestamp, nonce, digest].join('\n')
const signature = createHmac('sha256', secret).update(canonical).digest('hex')

const response = await fetch(`${baseUrl}${path}`, {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    'x-getech-timestamp': timestamp,
    'x-getech-nonce': nonce,
    'x-getech-signature': signature,
  },
  body: raw,
})

const result = await response.json().catch(() => ({}))
if (!response.ok) {
  console.error(`Provisioning failed (${response.status}):`, result)
  process.exit(1)
}

const inviteUrl = `${baseUrl}/invite/${inviteToken}`
console.log(`Provisioned ${body.username} in ${slug}`)
console.log(`  workspaceId  ${result.workspaceId}`)
console.log(`  userId       ${result.userId}`)
console.log(`  invitationId ${result.invitationId}`)
console.log(`  invite URL   ${inviteUrl}`)

// The invitee normally opens the link and chooses a password. With PILOT_PASSWORD
// set we do the same POST the invite form does, so the account ends up active.
const password = process.env.PILOT_PASSWORD
if (!password) {
  console.log('\nOpen the invite URL to set a password, or re-run with PILOT_PASSWORD set.')
  process.exit(0)
}
if (password.length < 12) throw new Error('PILOT_PASSWORD must be at least 12 characters')

const form = new URLSearchParams({ token: inviteToken, password, confirm: password })
const accept = await fetch(`${baseUrl}/api/auth/invite`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/x-www-form-urlencoded', Origin: baseUrl },
  body: form,
  redirect: 'manual',
})
const location = accept.headers.get('location') || ''
if (location.includes('invite=accepted')) console.log(`\nInvitation accepted. ${body.username} is active.`)
else {
  console.error(`\nInvitation not accepted (${accept.status}) -> ${location || '(no redirect)'}`)
  process.exit(1)
}
