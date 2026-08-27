// Local launcher for next dev/start.
//
// Next never lets .env.local override a variable that already exists in
// process.env. This machine carries a stale user-level OPENAI_API_KEY from a
// closed account, so the server silently authenticated with a dead key and
// every model call came back 429 "You have no credits remaining" while the key
// in .env.local was fine.
//
// Dropping the inherited values here lets .env.local supply them. Anything not
// present in .env.local is simply unset, which fails loudly rather than
// silently using the wrong account.
//
// Usage: node scripts/next-local.mjs <dev|start> apps/web -p 3002

const SHADOWED = [
  'OPENAI_API_KEY',
  'ANTHROPIC_API_KEY',
  'DATABASE_URL',
]

const dropped = SHADOWED.filter((name) => name in process.env)
for (const name of dropped) delete process.env[name]
if (dropped.length) console.log(`[next-local] ignoring inherited env: ${dropped.join(', ')}`)

// next lives in apps/web/node_modules, not the repo root, so resolve it by path.
const bin = new URL('../apps/web/node_modules/next/dist/bin/next', import.meta.url)
await import(bin.href)
