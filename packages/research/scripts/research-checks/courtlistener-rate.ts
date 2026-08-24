import { createRollingWindowLimiter, nextSlot, type SharedBudget } from "../../src/providers/rate-limit";
import { group, invariant, invariantTrue } from "./harness";

/**
 * A shared budget standing in for Postgres: one store, its own clock, and
 * `claim` serialized the way the advisory lock serializes the real one. Two
 * limiters pointed at it are two processes on one account.
 */
function fakeSharedBudget(startAt = 0) {
  const starts: number[] = [];
  let clock = startAt;
  let chain: Promise<unknown> = Promise.resolve();
  let claims = 0;
  const budget: SharedBudget = {
    claim(horizonMs, decide) {
      const task = chain.then(() => {
        claims += 1;
        const visible = starts.filter((s) => s > clock - horizonMs);
        const decision = decide(clock, visible);
        if (decision.granted) starts.push(clock);
        return decision.value;
      });
      chain = task.catch(() => undefined);
      return task;
    },
  };
  return {
    budget,
    starts,
    claims: () => claims,
    advance: (ms: number) => { clock += ms; },
  };
}

export async function run(): Promise<void> {
  group("CourtListener — rolling-window pacing");
  const limiter = createRollingWindowLimiter([{ max: 2, windowMs: 35 }], 100);
  const started = Date.now();
  await Promise.all([limiter.reserve(), limiter.reserve(), limiter.reserve()]);
  invariantTrue("CourtListener limiter paces the next rolling-window tranche", Date.now() - started >= 30);

  const blocked = createRollingWindowLimiter([{ max: 1, windowMs: 1_000 }], 2_000);
  await blocked.reserve();
  const controller = new AbortController();
  const waiting = blocked.reserve(controller.signal).then(() => false, () => true);
  controller.abort();
  invariant("CourtListener pacing wait is cancellation-aware", await waiting, true);

  // The exhaustion message reaches a lawyer verbatim as Sweep.detail, so it has
  // to answer the only question they can act on: wait for this, or come back
  // later? Naming the window and the delay is what makes that answerable.
  const exhausted = createRollingWindowLimiter(
    [{ max: 1, windowMs: 3_600_000, label: "hourly" }],
    1_000,
  );
  await exhausted.reserve();
  const message = await exhausted.reserve().then(() => "", (e: unknown) => (e as Error).message);
  invariantTrue("Exhaustion names the window that ran out", message.includes("hourly cap (1 requests)"));
  invariantTrue("Exhaustion says how long the wait is", /frees up in about \d+ (minute|hour)s?\./.test(message));
  invariantTrue("Exhaustion fits the 140-char Sweep.detail budget", message.length <= 140);

  group("CourtListener — budget shared across processes");

  // The whole point of migration 012. CourtListener meters per account, so two
  // processes must not each get the full allowance. Before the shared store,
  // this pair issued six requests against a cap of three.
  const shared = fakeSharedBudget();
  const windows = [{ max: 3, windowMs: 3_600_000, label: "hourly" }];
  const web = createRollingWindowLimiter(windows, 1_000, () => shared.budget);
  const script = createRollingWindowLimiter(windows, 1_000, () => shared.budget);
  await web.reserve();
  await script.reserve();
  await web.reserve();
  const overflow = await script.reserve().then(() => "", (e: unknown) => (e as Error).message);
  invariant("Two processes spend ONE account budget, not one each", shared.starts.length, 3);
  invariantTrue("The process that runs into the shared cap is refused", overflow.includes("hourly cap (3 requests)"));

  // Reads and writes interleaved by another process would let both sides see
  // the same count and both proceed, which is the failure the advisory lock
  // exists to stop. Concurrency here must still not exceed the cap.
  const raced = fakeSharedBudget();
  const oneEach = [1, 2, 3, 4].map(() =>
    createRollingWindowLimiter([{ max: 2, windowMs: 3_600_000, label: "hourly" }], 1_000, () => raced.budget),
  );
  const outcomes = await Promise.all(
    oneEach.map((l) => l.reserve().then(() => "granted", () => "refused")),
  );
  invariant("Concurrent claims cannot overspend the shared cap", raced.starts.length, 2);
  invariant("Refusals are reported, not swallowed", outcomes.filter((o) => o === "refused").length, 2);

  // A database blip must not take out case-law search. It degrades to counting
  // in this process, which is exactly the behaviour that predated the shared
  // store — never worse than what we already had.
  const broken: SharedBudget = { claim: () => Promise.reject(new Error("ECONNREFUSED")) };
  const resilient = createRollingWindowLimiter([{ max: 1, windowMs: 3_600_000, label: "hourly" }], 1_000, () => broken);
  const survived = await resilient.reserve().then(() => true, () => false);
  invariantTrue("An unreachable shared budget falls back instead of failing", survived);
  const stillCapped = await resilient.reserve().then(() => "", (e: unknown) => (e as Error).message);
  invariantTrue("The fallback still enforces the cap locally", stillCapped.includes("hourly cap (1 requests)"));

  const strictSharedFailure = createRollingWindowLimiter(
    [{ max: 1, windowMs: 3_600_000, label: "hourly" }],
    1_000,
    () => broken,
    () => false,
  );
  const strictSharedMessage = await strictSharedFailure.reserve().then(
    () => "",
    (e: unknown) => (e as Error).message,
  );
  invariant(
    "An authenticated shared account fails visibly when coordination is unavailable",
    strictSharedMessage,
    "ECONNREFUSED",
  );

  // Over-budget is not a database failure. If it were treated as one the
  // limiter would fall back to an empty local counter and grant the request,
  // silently disabling the limit it just enforced.
  const full = fakeSharedBudget();
  const strict = createRollingWindowLimiter([{ max: 1, windowMs: 3_600_000, label: "hourly" }], 1_000, () => full.budget);
  await strict.reserve();
  const claimsBefore = full.claims();
  await strict.reserve().then(() => "", () => "");
  invariant("Exhaustion propagates rather than retrying locally", full.claims(), claimsBefore + 1);
  invariant("A refused claim records nothing", full.starts.length, 1);

  // The shared and local paths must agree, or a budget read through Postgres
  // would mean something different from one read in memory.
  const rule = [{ max: 2, windowMs: 1_000, label: "hourly" }];
  invariant("nextSlot grants while a window has room", nextSlot([0], 100, rule).waitMs, 0);
  invariant("nextSlot waits out the oldest start in a full window", nextSlot([0, 50], 100, rule).waitMs, 900);
  invariant("nextSlot names the window it is waiting on", nextSlot([0, 50], 100, rule).binding?.label, "hourly");
  invariant("nextSlot ignores starts that have aged out", nextSlot([0, 50], 1_100, rule).waitMs, 0);
}
