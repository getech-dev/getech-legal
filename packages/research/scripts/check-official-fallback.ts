// Offline checks only. Do not load local API credentials or the live run suite.
import { run as official } from './research-checks/official-us'
import { run as fallback } from './research-checks/web-fallback'
import { run as scout } from './research-checks/web-scout'
import { report } from './research-checks/harness'

async function main() {
  await official()
  await fallback()
  await scout()
  report()
}
main().catch(error => { console.error(error); process.exitCode = 1 })
