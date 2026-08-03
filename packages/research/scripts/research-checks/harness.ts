// A test harness small enough to read in one sitting.
//
// The research engine's checks used to live as throwaway scripts in a session
// scratchpad, which meant every regression had to be rediscovered from scratch.
// These live in the repo instead. Run them with:
//
//   npx tsx scripts/research-checks/run.ts
//
// Two tiers, and the distinction matters:
//
//   invariant() — must hold with no network at all. These are the promises the
//                 product is sold on, so a check that only passes when ten
//                 government APIs are reachable is not a check on the promise.
//
//   observed()  — needs the live repositories. Reported separately and never
//                 allowed to mask an invariant failure, because an offline
//                 laptop must not look like a passing build.

export type Tier = "invariant" | "observed";

type Result = { tier: Tier; group: string; name: string; ok: boolean; detail: string };

const results: Result[] = [];
let currentGroup = "ungrouped";

export function group(name: string): void {
  currentGroup = name;
}

function record(tier: Tier, name: string, ok: boolean, detail: string): void {
  results.push({ tier, group: currentGroup, name, ok, detail });
  const mark = ok ? "  ok  " : " FAIL ";
  const line = `${mark} [${tier === "invariant" ? "inv" : "obs"}] ${name}`;
  console.log(ok ? line : `${line}\n         ${detail}`);
}

function show(value: unknown): string {
  return typeof value === "string" ? value : JSON.stringify(value);
}

/** Must hold offline. A failure here is a broken promise, not a flaky network. */
export function invariant(name: string, got: unknown, want: unknown): void {
  const ok = show(got) === show(want);
  record("invariant", name, ok, `got ${show(got)}\n         want ${show(want)}`);
}

export function invariantTrue(name: string, got: boolean, why = ""): void {
  record("invariant", name, got === true, why || "expected true");
}

/** Needs the live repositories. Reported apart so it cannot mask a real failure. */
export function observed(name: string, got: unknown, want: unknown): void {
  const ok = show(got) === show(want);
  record("observed", name, ok, `got ${show(got)}\n         want ${show(want)}`);
}

/** A note for the reader — no pass or fail attached. */
export function note(text: string): void {
  console.log(`  ·    ${text}`);
}

export function heading(text: string): void {
  console.log(`\n${text}\n${"─".repeat(text.length)}`);
}

/**
 * Exit 1 only when an INVARIANT fails.
 *
 * An observed failure is usually a repository being slow or down, which is not
 * a reason to fail a build — but it is printed loudly, because it is also how a
 * silently changed upstream API would first show itself.
 */
export function report(): never {
  const inv = results.filter((r) => r.tier === "invariant");
  const obs = results.filter((r) => r.tier === "observed");
  const invFailed = inv.filter((r) => !r.ok);
  const obsFailed = obs.filter((r) => !r.ok);

  heading("Summary");
  console.log(`invariants  ${inv.length - invFailed.length}/${inv.length} passed`);
  console.log(`observed    ${obs.length - obsFailed.length}/${obs.length} passed`);

  if (obsFailed.length > 0) {
    console.log(`\nLive-repository checks that did not pass (network or upstream change):`);
    for (const r of obsFailed) console.log(`  · ${r.group} — ${r.name}`);
  }
  if (invFailed.length > 0) {
    console.log(`\nBROKEN INVARIANTS — do not ship:`);
    for (const r of invFailed) console.log(`  · ${r.group} — ${r.name}`);
    process.exit(1);
  }
  console.log(`\nAll invariants hold.`);
  process.exit(0);
}
