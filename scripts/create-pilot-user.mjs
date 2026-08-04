import { randomBytes, scrypt as scryptCallback } from 'node:crypto'
import { promisify } from 'node:util'
import pg from 'pg'

const { Pool } = pg
const scrypt = promisify(scryptCallback)
const required = ['DATABASE_URL', 'PILOT_USERNAME', 'PILOT_PASSWORD']
for (const key of required) if (!process.env[key]) throw new Error(`${key} is required`)
if (process.env.PILOT_PASSWORD.length < 12) throw new Error('PILOT_PASSWORD must be at least 12 characters')

const slug = process.env.PILOT_WORKSPACE_SLUG || 'cok-pilot'
const storageSlug = process.env.PILOT_STORAGE_SLUG || slug
const validSlug = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
if (!validSlug.test(slug) || slug.length > 80) throw new Error('PILOT_WORKSPACE_SLUG must be a lowercase hyphenated slug (maximum 80 characters)')
if (!validSlug.test(storageSlug) || storageSlug.length > 80) throw new Error('PILOT_STORAGE_SLUG must be a lowercase hyphenated slug (maximum 80 characters)')
const workspaceName = process.env.PILOT_WORKSPACE_NAME || 'Cok pilot workspace'
const displayName = process.env.PILOT_DISPLAY_NAME || process.env.PILOT_USERNAME
const limit = Math.max(0, Number(process.env.PILOT_DAILY_RESEARCH_LIMIT || 10))
const salt = randomBytes(16)
const derived = await scrypt(process.env.PILOT_PASSWORD, salt, 64)
const encoded = `scrypt$${salt.toString('base64url')}$${Buffer.from(derived).toString('base64url')}`
const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 1 })
try {
  await pool.query('begin')
  const workspace = await pool.query(
    `insert into pilot_workspaces (slug, storage_slug, display_name, status, module_legal, module_admin, daily_research_limit, trial_ends_at)
     values ($1, $2, $3, 'trial', true, false, $4, now() + interval '30 days')
     on conflict (slug) do update set display_name = excluded.display_name, daily_research_limit = excluded.daily_research_limit, updated_at = now()
     returning id`, [slug, storageSlug, workspaceName, limit],
  )
  await pool.query(
    `insert into pilot_users (workspace_id, username, display_name, role, password_hash)
     values ($1, lower($2), $3, 'owner', $4)
     on conflict (workspace_id, username) do update set display_name = excluded.display_name, password_hash = excluded.password_hash, status = 'active'`,
    [workspace.rows[0].id, process.env.PILOT_USERNAME, displayName, encoded],
  )
  await pool.query('commit')
  console.log(`Pilot user ${process.env.PILOT_USERNAME} is ready in ${slug}.`)
} catch (error) {
  await pool.query('rollback')
  throw error
} finally {
  await pool.end()
}
