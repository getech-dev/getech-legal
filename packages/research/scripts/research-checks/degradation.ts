// A repository that fails must never look like a repository with nothing in it.
//
// Tested by fault injection rather than by hoping a real API breaks: `fetch` is
// replaced so that requests to a chosen host fail, and the sweep is then read.
// This is the one failure mode with a direct route to professional harm — a
// lawyer told "nothing relevant" concludes there is no authority on the point,
// and acts on it.

import { gatherEvidence } from "../../src/engine";
import { isDegraded } from "../../src/types";
import { PROBLEMS } from "../../src/problems";
import { group, heading, invariant, note, observed } from "./harness";

/** Run a sweep with every request to `hostPattern` failing. */
async function withHostDown<T>(hostPattern: RegExp, fn: () => Promise<T>): Promise<T> {
  const real = globalThis.fetch;
  globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
    const url =
      typeof input === "string" ? input : input instanceof URL ? input.href : (input as Request).url;
    if (hostPattern.test(url)) return Promise.reject(new Error("simulated network failure"));
    return real(input as never, init);
  }) as typeof fetch;
  try {
    return await fn();
  } finally {
    globalThis.fetch = real;
  }
}

export async function run(): Promise<void> {
  heading("Degradation — a failure never reads as an absence of law");
  group("degradation");

  // The message a lawyer would act on. Asserted offline because it is pure logic.
  const clean = PROBLEMS.noEvidence(["uk"], []);
  const degraded = PROBLEMS.noEvidence(["uk"], ["legislation.gov.uk"]);
  invariant(
    "a complete-but-empty search may say the repositories held nothing",
    /answered, and none held authority/i.test(clean.detail),
    true,
  );
  invariant(
    "a degraded search must NOT claim the repositories held nothing",
    /none held authority/i.test(degraded.detail),
    false,
  );
  invariant(
    "…and must say it was incomplete",
    /incomplete search, not as an absence of law/i.test(degraded.detail),
    true,
  );
  invariant("a degraded empty result is retryable", degraded.retryable, true);
  invariant("a genuinely empty result is not retryable", clean.retryable, false);
  invariant(
    "isDegraded covers every status that is not a clean answer",
    ["error", "partial", "not_connected", "not_licensed"].every((status) =>
      isDegraded({
        provider: "legislation",
        label: "l",
        jurisdiction: "uk",
        status: status as "error",
        found: 0,
        ms: 0,
      }),
    ),
    true,
  );
  invariant(
    "…and does not flag a clean answer",
    ["ok", "empty", "skipped"].some((status) =>
      isDegraded({
        provider: "legislation",
        label: "l",
        jurisdiction: "uk",
        status: status as "ok",
        found: 0,
        ms: 0,
      }),
    ),
    false,
  );

  // Fault injection through the real engine.
  note("Injecting a total failure of legislation.gov.uk and reading the sweep…");
  const run1 = await withHostDown(/legislation\.gov\.uk/i, () =>
    gatherEvidence("when can a liquidator disclaim an onerous lease", ["uk"]),
  );
  const leg = run1.sweeps.find((s) => s.provider === "legislation");
  observed("a wholly failed repository reports error, never empty", leg?.status, "error");
  observed("…and carries the reason", Boolean(leg?.detail), true);
  if (leg) note(`status=${leg.status} failed=${leg.failed}/${leg.issued} detail=${leg.detail}`);
  observed(
    "…and is counted as degraded, so the empty-result message changes",
    leg ? isDegraded(leg) : false,
    true,
  );
}
