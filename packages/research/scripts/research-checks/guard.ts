// The route guard. Pure logic, so all of it is an invariant.
//
// What is asserted here is the ORDER as much as the limits: an abusive caller has
// to be refused before the engine fetches anything or spends anything, or the
// guard is just accounting for damage already done.

import {
  guardPaidResearch,
  guardResearchRequest,
  guardState,
  paidRunCap,
  resetGuard,
} from "../../src/guard";
import {
  createPreviewSession,
  previewGateEnabled,
  validAccessCode,
  validPreviewSession,
} from "../../src/preview-session";
import {
  acceptPreviewAttempt,
  resetPreviewAttempts,
} from "../../src/preview-attempts";
import { group, heading, invariant, note } from "./harness";

function request(ip: string, token?: string): Request {
  const headers: Record<string, string> = { "x-forwarded-for": `${ip}, 10.0.0.1, 10.0.0.2` };
  if (token) headers["x-research-token"] = token;
  return new Request("https://getech.dev/api/research/run", { method: "POST", headers });
}

export async function run(): Promise<void> {
  heading("Route guard");
  group("guard");

  resetGuard();

  // Free surveys are generous; paid briefs are not. A prospective client has to
  // be able to try the free path without hitting a wall.
  let surveysAccepted = 0;
  for (let i = 0; i < 20; i++) {
    if (guardResearchRequest(request("1.1.1.1")).ok) surveysAccepted++;
  }
  invariant("free surveys are capped per minute", surveysAccepted, 12);

  resetGuard();
  let briefsAccepted = 0;
  for (let i = 0; i < 20; i++) {
    if (guardPaidResearch(request("2.2.2.2")).ok) briefsAccepted++;
  }
  invariant("paid briefs are capped much tighter than surveys", briefsAccepted, 3);
  invariant("…and tighter than the free ceiling", briefsAccepted < 12, true);
  resetGuard();
  guardResearchRequest(request("2.2.2.3"));
  invariant("retrieval-only traffic never spends the paid budget", guardState().paidToday, 0);
  invariant("invalid paid-cap config falls back safely", paidRunCap("not-a-number"), 60);
  invariant("zero cannot disable the daily paid cap", paidRunCap("0"), 60);
  invariant("an extreme cap is bounded", paidRunCap("999999999"), 10_000);

  // Per-caller, not global: one abusive client must not lock out everyone else.
  resetGuard();
  for (let i = 0; i < 12; i++) guardResearchRequest(request("3.3.3.3"));
  invariant(
    "a different caller is unaffected by an exhausted one",
    guardResearchRequest(request("4.4.4.4")).ok,
    true,
  );

  // The forwarded-for trap: taking the wrong entry buckets every caller behind a
  // proxy into one key, and the limiter silently becomes global.
  resetGuard();
  for (let i = 0; i < 12; i++) guardResearchRequest(request("5.5.5.5"));
  const otherBehindSameProxy = guardResearchRequest(request("6.6.6.6"));
  invariant(
    "callers are keyed on the FIRST x-forwarded-for entry, not the proxy chain",
    otherBehindSameProxy.ok,
    true,
  );

  // Refusals have to be actionable rather than a bare 429.
  resetGuard();
  for (let i = 0; i < 12; i++) guardResearchRequest(request("7.7.7.7"));
  const refusal = guardResearchRequest(request("7.7.7.7"));
  invariant("a refusal is a 429", refusal.ok === false && refusal.status === 429, true);
  invariant(
    "…and says when to come back",
    refusal.ok === false && typeof refusal.retryAfter === "number" && refusal.retryAfter > 0,
    true,
  );

  // The shared secret, when configured.
  heading("Route guard — shared secret");
  group("guard-token");
  const saved = process.env.RESEARCH_API_TOKEN;
  process.env.RESEARCH_API_TOKEN = "test-token-value";
  resetGuard();
  const noToken = guardResearchRequest(request("8.8.8.8"));
  invariant(
    "no token is refused with 401 when a token is configured",
    noToken.ok === false && noToken.status === 401,
    true,
  );
  invariant(
    "a wrong token of the same length is refused",
    guardResearchRequest(request("8.8.8.8", "test-token-WRONG")).ok,
    false,
  );
  invariant(
    "the right token is accepted",
    guardResearchRequest(request("8.8.8.8", "test-token-value")).ok,
    true,
  );
  if (saved === undefined) delete process.env.RESEARCH_API_TOKEN;
  else process.env.RESEARCH_API_TOKEN = saved;
  resetGuard();
  invariant(
    "with no token configured the endpoint still works (the demo is not locked out)",
    guardResearchRequest(request("9.9.9.9")).ok,
    true,
  );

  heading("Preview session — users enter a code, never a backend token");
  group("preview-session");
  const savedGate = process.env.RESEARCH_PREVIEW_GATE_ENABLED;
  const savedCode = process.env.RESEARCH_DEMO_ACCESS_CODE;
  const savedSessionSecret = process.env.RESEARCH_SESSION_SECRET;
  process.env.RESEARCH_PREVIEW_GATE_ENABLED = "true";
  process.env.RESEARCH_DEMO_ACCESS_CODE = "correct-horse-battery-staple";
  process.env.RESEARCH_SESSION_SECRET = "preview-session-secret-is-distinct-and-long";
  invariant("the preview gate activates only when configured", previewGateEnabled(), true);
  invariant("the wrong access code is refused", validAccessCode("wrong"), false);
  invariant(
    "the configured access code is accepted without reaching the client again",
    validAccessCode("correct-horse-battery-staple"),
    true,
  );
  const session = createPreviewSession(1_000_000);
  invariant("a signed session is valid before expiry", validPreviewSession(session, 1_001_000), true);
  invariant("a modified session is refused", validPreviewSession(`${session}x`, 1_001_000), false);
  process.env.RESEARCH_SESSION_SECRET = process.env.RESEARCH_DEMO_ACCESS_CODE;
  invariant(
    "the access code cannot double as the session signing secret",
    validPreviewSession(session, 1_001_000),
    false,
  );
  let misconfiguredSessionRefused = false;
  try {
    createPreviewSession(1_001_000);
  } catch {
    misconfiguredSessionRefused = true;
  }
  invariant(
    "a misconfigured gate cannot mint a weakly signed session",
    misconfiguredSessionRefused,
    true,
  );
  process.env.RESEARCH_SESSION_SECRET = "preview-session-secret-is-distinct-and-long";
  invariant(
    "an expired session is refused",
    validPreviewSession(session, 1_000_000 + 8 * 24 * 60 * 60 * 1_000),
    false,
  );
  resetPreviewAttempts();
  for (let index = 0; index < 6; index++) {
    invariant(`preview attempt ${index + 1} is accepted`, acceptPreviewAttempt("10.0.0.1", index), true);
  }
  invariant("the seventh preview attempt is rate-limited", acceptPreviewAttempt("10.0.0.1", 7), false);
  invariant(
    "the preview attempt window recovers",
    acceptPreviewAttempt("10.0.0.1", 15 * 60_000 + 8),
    true,
  );
  resetPreviewAttempts();
  if (savedGate === undefined) delete process.env.RESEARCH_PREVIEW_GATE_ENABLED;
  else process.env.RESEARCH_PREVIEW_GATE_ENABLED = savedGate;
  if (savedCode === undefined) delete process.env.RESEARCH_DEMO_ACCESS_CODE;
  else process.env.RESEARCH_DEMO_ACCESS_CODE = savedCode;
  if (savedSessionSecret === undefined) delete process.env.RESEARCH_SESSION_SECRET;
  else process.env.RESEARCH_SESSION_SECRET = savedSessionSecret;

  const state = guardState();
  note(`daily paid cap: ${state.paidCap} briefs (RESEARCH_MAX_PAID_RUNS_PER_DAY)`);
  note("In-memory counters: on serverless the effective limit is per instance. This is a");
  note("guard against accidents and casual abuse, not a determined attacker — a shared");
  note("counter or the platform firewall is the durable fix.");
  resetGuard();
}
