import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { localResearchWithoutDatabase } from '../lib/research/local-development'

const local: NodeJS.ProcessEnv = { NODE_ENV: 'development', LOCAL_RESEARCH_DEV: 'true', PILOT_AUTH_ENABLED: 'false' }
assert.equal(localResearchWithoutDatabase(local), true)
for (const changed of [
  { NODE_ENV: 'production' }, { NODE_ENV: 'test' }, { LOCAL_RESEARCH_DEV: undefined },
  { PILOT_AUTH_ENABLED: 'true' }, { PILOT_AUTH_ENABLED: undefined }, { DATABASE_URL: 'configured' },
]) assert.equal(localResearchWithoutDatabase({ ...local, ...changed } as NodeJS.ProcessEnv), false)
const launch = spawnSync(process.execPath, ['scripts/dev-research.mjs'], {
  env: { ...process.env, NODE_ENV: 'production' }, encoding: 'utf8', windowsHide: true,
})
assert.notEqual(launch.status, 0)
assert.match(launch.stderr, /refuses production mode/)
console.log('PASS explicit local-only storage mode; production, authenticated and database-backed paths remain protected; launcher refuses production')
