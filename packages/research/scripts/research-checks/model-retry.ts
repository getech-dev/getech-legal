// When a model call is worth trying again, and when trying again is just
// slower failing.
//
// THE FAILURE THIS EXISTS FOR. A research run makes six or seven model calls —
// alignment, the web scout, synthesis, verification, citation extraction — and
// before this there was no retry anywhere in the layer. One dropped connection
// on any one of them ended the run. Measured 2026-09-01: a New York housing
// matter died on a bare "fetch failed" after roughly five minutes of alignment
// and retrieval, having already spent CourtListener calls out of a 300/day
// allowance, and the remedy offered to the user was "try again shortly" — which
// means paying that cost a second time.
//
// THE OPPOSITE MISTAKE IS WORSE, AND WE NEARLY MADE IT ON THE SAME DAY. Hours
// earlier the OpenAI balance reached zero and every call returned 429. A retry
// loop that reads 429 as "the provider is busy, wait and try again" would have
// backed off politely against an account that could not recover without a human
// adding money — turning an instant, legible billing error into a run that
// hangs. So the classifier reads the BODY, not the status, exactly as
// problemFromError already does.

import { group, heading, invariantTrue, note } from "./harness";
import { MODEL_ATTEMPTS, callModel, retryableFailure, retryableThrow } from "../../src/model";

export async function run(): Promise<void> {
  heading("Model retry");

  group("worth trying again");
  {
    invariantTrue("a 500 is the provider having a bad moment", retryableFailure(500, "{}"));
    invariantTrue("a 502 from a proxy likewise", retryableFailure(502, "{}"));
    invariantTrue("a 503 likewise", retryableFailure(503, "{}"));
    invariantTrue(
      "a plain 429 is a rate limit — the one thing backoff is actually for",
      retryableFailure(429, '{"type":"rate_limit_exceeded"}'),
    );
  }

  group("not worth trying again");
  {
    // The case that made this file. On 2026-09-01 every call returned this.
    invariantTrue(
      "a 429 that means the account is out of money is NOT retried",
      retryableFailure(429, '{"message":"You have no credits remaining.","type":"insufficient_quota"}') === false,
      "retrying an exhausted balance turns an instant billing error into a hang",
    );
    invariantTrue(
      "…and it is recognised by wording, not by status alone",
      retryableFailure(429, '{"message":"exceeded your current quota"}') === false,
    );
    invariantTrue(
      "a 401 is a bad credential, and it is bad on the third attempt too",
      retryableFailure(401, "{}") === false,
    );
    invariantTrue("a 403 likewise", retryableFailure(403, "{}") === false);
    invariantTrue(
      "a 400 is a malformed request; the provider will reject it again",
      retryableFailure(400, '{"message":"invalid schema"}') === false,
    );
  }

  group("thrown connections");
  {
    // "fetch failed" is what undici gives for a dropped connection, and it is
    // the exact string the run of 2026-09-01 died on.
    invariantTrue("a dropped connection is retried", retryableThrow(new Error("fetch failed")));
    invariantTrue("ECONNRESET is retried", retryableThrow(new Error("read ECONNRESET")));
    invariantTrue("a DNS blip is retried", retryableThrow(new Error("getaddrinfo EAI_AGAIN api.openai.com")));
    invariantTrue("a hung socket is retried", retryableThrow(new Error("socket hang up")));

    // The deadline belonged to the CALLER. Retrying past it spends time the
    // caller has already said it does not have, and an aborted signal usually
    // means the user closed the tab.
    const aborted = new Error("This operation was aborted");
    aborted.name = "AbortError";
    invariantTrue("an abort is the caller giving up, not the provider failing", retryableThrow(aborted) === false);
    const timedOut = new Error("The operation was aborted due to timeout");
    timedOut.name = "TimeoutError";
    invariantTrue("a timeout is the caller's deadline, not a transient fault", retryableThrow(timedOut) === false);

    invariantTrue(
      "an ordinary programming error is not a network failure",
      retryableThrow(new TypeError("x is not a function")) === false,
      "retrying a bug three times just costs three times as long to see it",
    );
  }

  group("bounded");
  {
    invariantTrue(
      "three attempts, not more",
      MODEL_ATTEMPTS === 3,
      `MODEL_ATTEMPTS is ${MODEL_ATTEMPTS} — a per-call budget multiplies across the six or seven calls in a run`,
    );
  }

  // PROVING THE CLASSIFIER IS NOT PROVING THE RETRY. Everything above tests two
  // pure predicates; none of it shows that callModel actually loops, or that it
  // stops. These drive the real function with a stubbed transport.
  group("the loop itself");
  {
    const realFetch = globalThis.fetch;
    const realProvider = process.env.RESEARCH_MODEL_PROVIDER;
    const realKey = process.env.OPENAI_API_KEY;
    process.env.RESEARCH_MODEL_PROVIDER = "openai";
    process.env.OPENAI_API_KEY = process.env.OPENAI_API_KEY || "sk-test-not-a-real-key";

    const ok = (body: unknown) =>
      new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
    const request = {
      purpose: "citation" as const,
      instructions: "",
      input: "",
      maxOutputTokens: 16,
      effort: "low" as const,
      timeoutMs: 30_000,
    };

    try {
      // Two dropped connections, then a good answer. The caller should never
      // learn that the first two happened.
      let calls = 0;
      globalThis.fetch = (async () => {
        calls += 1;
        if (calls < 3) throw new Error("fetch failed");
        return ok({ output: [{ type: "message", content: [{ type: "output_text", text: "recovered" }] }] });
      }) as typeof fetch;
      const recovered = await callModel(request);
      invariantTrue(
        "two dropped connections are absorbed and the third attempt is returned",
        recovered.ok && calls === 3,
        `ok=${recovered.ok} after ${calls} attempts`,
      );

      // A run that keeps failing must still end, and must surface the real error.
      calls = 0;
      globalThis.fetch = (async () => {
        calls += 1;
        throw new Error("fetch failed");
      }) as typeof fetch;
      let threw = "";
      try {
        await callModel(request);
      } catch (error) {
        threw = error instanceof Error ? error.message : String(error);
      }
      invariantTrue(
        "a persistent outage stops at the attempt limit and reports the real cause",
        calls === MODEL_ATTEMPTS && /fetch failed/.test(threw),
        `stopped after ${calls} attempts, threw ${threw || "nothing"}`,
      );

      // The billing case, end to end: it must come back on the FIRST attempt.
      calls = 0;
      globalThis.fetch = (async () => {
        calls += 1;
        return new Response(
          JSON.stringify({ error: { message: "You have no credits remaining.", type: "insufficient_quota" } }),
          { status: 429, headers: { "content-type": "application/json" } },
        );
      }) as typeof fetch;
      const broke = await callModel(request);
      invariantTrue(
        "an exhausted balance is reported at once, never backed off against",
        !broke.ok && broke.httpStatus === 429 && calls === 1,
        `${calls} attempt(s) for a billing 429 — anything above 1 is a hang the user cannot explain`,
      );

      // A 400 is the request's fault; three identical rejections help nobody.
      calls = 0;
      globalThis.fetch = (async () => {
        calls += 1;
        return new Response(JSON.stringify({ error: { message: "invalid schema" } }), { status: 400 });
      }) as typeof fetch;
      await callModel(request);
      invariantTrue("a malformed request is not sent three times", calls === 1, `${calls} attempts`);
    } finally {
      globalThis.fetch = realFetch;
      if (realProvider === undefined) delete process.env.RESEARCH_MODEL_PROVIDER;
      else process.env.RESEARCH_MODEL_PROVIDER = realProvider;
      if (realKey === undefined) delete process.env.OPENAI_API_KEY;
      else process.env.OPENAI_API_KEY = realKey;
    }
  }

  note(
    "Backoff is exponential with full jitter: a run fires several calls at once, and a fixed delay would bring them all back in step to collide again.",
  );
}
