// Is there enough CourtListener capacity to run something worth reading?
//
// WHY. A measurement paced against the hourly window alone read 0/70 and looked
// healthy while the DAILY budget was already spent. Seven scenarios then ran
// against a provider that answered nothing and were recorded as gate failures.
// Every configured window has to clear, not just the one that happens to be
// convenient to query.
//
//   npx tsx scripts/provider-capacity.ts            # report
//   npx tsx scripts/provider-capacity.ts --need 35  # exit 0 only if 35 calls are free
//
// Exit codes: 0 capacity available; 3 insufficient. Intended for a runner to
// gate on, so no future harness has to reimplement this and get it wrong again.

import { loadRepoEnv } from "../src/load-env";
loadRepoEnv();

import { sharedRateBudget } from "../src/providers/rate-budget-store";

/**
 * `budget` marks the windows that can actually starve a run.
 *
 * The per-minute window is PACING, not budget: a scenario spends its calls over
 * several minutes and the limiter simply queues within that window. Counting it
 * as budget made the check useless — 9 is always the smallest number present, so
 * "free in the tightest window" was permanently 9 and every request for 40 calls
 * was refused, including on a morning with 150 calls genuinely free.
 */
const WINDOWS = [
  { label: "per-minute", max: Number(process.env.COURTLISTENER_REQUESTS_PER_MINUTE) || 9, windowMs: 60_500, budget: false },
  { label: "hourly", max: Number(process.env.COURTLISTENER_REQUESTS_PER_HOUR) || 70, windowMs: 3_600_500, budget: true },
  { label: "daily", max: Number(process.env.COURTLISTENER_REQUESTS_PER_DAY) || 285, windowMs: 86_400_500, budget: true },
] as const;

/**
 * Read the same reservation ledger the limiter itself uses.
 *
 * Deliberately through `claim` with `granted: false`, so this records nothing:
 * a capacity check that consumed capacity would be its own bug. Reading the
 * real ledger rather than issuing separate SQL also means this cannot drift
 * away from what the limiter actually enforces.
 */
async function usedPerWindow(): Promise<number[] | undefined> {
  const budget = sharedRateBudget("courtlistener");
  if (!budget) return undefined;
  const horizon = Math.max(...WINDOWS.map((window) => window.windowMs));
  return budget.claim(horizon, (nowMs, starts) => ({
    granted: false,
    value: WINDOWS.map((window) => starts.filter((start) => nowMs - start < window.windowMs).length),
  }));
}

async function main(): Promise<void> {
  const needIndex = process.argv.indexOf("--need");
  const need = needIndex >= 0 ? Number(process.argv[needIndex + 1]) || 1 : 0;

  const spentPerWindow = await usedPerWindow();
  let tightest = Number.POSITIVE_INFINITY;
  if (spentPerWindow) {
    WINDOWS.forEach((window, index) => {
      const free = window.max - spentPerWindow[index];
      if (window.budget) tightest = Math.min(tightest, free);
      console.log(`${window.label.padEnd(11)} ${spentPerWindow[index]}/${window.max} used, ${free} free${window.budget ? "" : "  (pacing, not budget)"}`);
    });
  }

  if (!spentPerWindow) {
    // Unknown capacity is not spare capacity. Refuse rather than guess.
    console.log("\nRefusing: capacity cannot be confirmed, and an unconfirmed window is not an empty one.");
    process.exitCode = 3;
    return;
  }
  console.log(`\nfree in the tightest window: ${tightest}`);
  if (need > 0 && tightest < need) {
    console.log(`Insufficient for a run needing ${need} calls. A starved run produces false failures, not findings.`);
    process.exitCode = 3;
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
