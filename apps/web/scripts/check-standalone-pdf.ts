import assert from 'node:assert/strict'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { run } from '../../../packages/research/scripts/research-checks/official-us'

async function main() {
  const previous = process.cwd()
  const standalone = fileURLToPath(new URL('../.next/standalone/', import.meta.url))
  try {
    process.chdir(path.join(standalone, 'apps/web'))
    const resolve = createRequire(path.join(process.cwd(), 'parser-probe.cjs')).resolve
    const parser = resolve('pdf-parse')
    assert.ok(path.relative(standalone, parser).split(path.sep)[0] !== '..', 'parser must resolve inside the standalone artifact')
    // Runs the same terminable worker as retrieval, from server.js's actual
    // working directory. Resolving the package alone misses absent worker assets.
    await run()
    console.log('PASS standalone artifact: official PDF extraction, empty-text rejection and abort handling')
  } finally { process.chdir(previous) }
}
main().catch(error => { console.error(error); process.exitCode = 1 })
