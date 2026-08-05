import { createRollingWindowLimiter } from "../../src/providers/rate-limit";
import { group, invariant, invariantTrue } from "./harness";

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
}
