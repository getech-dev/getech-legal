// The provider layer. These are the properties that decide whether a brief is
// served, withheld, or misreported, so they are invariants rather than
// observations — none of them touch the network.

import { interpretSynthesisPayload } from "../../src/engine";
import {
  activeProvider,
  apiCredential,
  modelFingerprint,
  modelFor,
  normaliseAnthropic,
  payloadText,
  providerCanCertify,
} from "../../src/model";
import { DIMENSIONS, REQUIRED_CELLS, evaluateGate } from "./readiness-math";
import { group, heading, invariant, invariantTrue } from "./harness";

function withEnv<T>(vars: Record<string, string | undefined>, work: () => T): T {
  const previous: Record<string, string | undefined> = {};
  for (const [key, value] of Object.entries(vars)) {
    previous[key] = process.env[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  try {
    return work();
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

export async function run(): Promise<void> {
  heading("Model provider — selection, credentials, translation");

  group("provider selection");
  invariant(
    "the default provider is openai",
    withEnv({ RESEARCH_MODEL_PROVIDER: undefined }, () => activeProvider()),
    "openai",
  );
  invariant(
    "anthropic can be selected",
    withEnv({ RESEARCH_MODEL_PROVIDER: "anthropic" }, () => activeProvider()),
    "anthropic",
  );
  invariantTrue(
    "an unknown provider is refused rather than silently defaulted",
    withEnv({ RESEARCH_MODEL_PROVIDER: "gemini" }, () => {
      try {
        activeProvider();
        return false;
      } catch {
        return true;
      }
    }),
  );
  invariant(
    "each provider carries its own model names",
    withEnv({ RESEARCH_MODEL_PROVIDER: "anthropic", ANTHROPIC_RESEARCH_MODEL: "claude-x" }, () =>
      modelFor("synthesis"),
    ),
    "claude-x",
  );
  invariantTrue(
    "the fingerprint records the provider and every model it would use",
    withEnv({ RESEARCH_MODEL_PROVIDER: "anthropic" }, () => {
      const print = modelFingerprint();
      return (
        print.provider === "anthropic" &&
        Boolean(print.alignment && print.synthesis && print.verification && print.citation)
      );
    }),
  );

  group("subscription tokens are not API credentials");
  invariantTrue(
    "an sk-ant-oat subscription token is refused",
    withEnv({ ANTHROPIC_API_KEY: "sk-ant-oat01-not-a-real-token-value-for-testing" }, () => {
      try {
        apiCredential("anthropic");
        return false;
      } catch (error) {
        return error instanceof Error && /subscription\/OAuth token/i.test(error.message);
      }
    }),
  );
  invariantTrue(
    "a session token is refused",
    withEnv({ ANTHROPIC_API_KEY: "sk-ant-sid01-not-a-real-token-value-for-testing" }, () => {
      try {
        apiCredential("anthropic");
        return false;
      } catch {
        return true;
      }
    }),
  );
  invariantTrue(
    "a genuine API key is accepted",
    withEnv({ ANTHROPIC_API_KEY: "sk-ant-api03-not-a-real-key-value-for-testing" }, () => {
      try {
        return apiCredential("anthropic").startsWith("sk-ant-api");
      } catch {
        return false;
      }
    }),
  );
  invariantTrue(
    "a missing credential is named, not assumed",
    withEnv({ ANTHROPIC_API_KEY: undefined }, () => {
      try {
        apiCredential("anthropic");
        return false;
      } catch (error) {
        return error instanceof Error && /ANTHROPIC_API_KEY/.test(error.message);
      }
    }),
  );

  group("the scripted stand-in cannot certify anything");
  invariant(
    "scripted is selectable",
    withEnv({ RESEARCH_MODEL_PROVIDER: "scripted" }, () => activeProvider()),
    "scripted",
  );
  invariantTrue(
    "scripted is never the default",
    withEnv({ RESEARCH_MODEL_PROVIDER: undefined }, () => activeProvider() !== "scripted"),
  );
  invariantTrue(
    "scripted cannot certify a release",
    withEnv({ RESEARCH_MODEL_PROVIDER: "scripted" }, () => !providerCanCertify()),
  );
  invariantTrue(
    "real providers can certify",
    withEnv({ RESEARCH_MODEL_PROVIDER: "openai" }, () => providerCanCertify()),
  );
  invariantTrue(
    "scripted model identifiers are self-declaring",
    withEnv({ RESEARCH_MODEL_PROVIDER: "scripted" }, () => modelFor("synthesis").startsWith("scripted-")),
  );
  invariantTrue(
    "a scripted run fails the provenance gates even when everything else passes",
    (() => {
      const perfect = {
        scenarioCount: 30, scoredCount: 30, aggregatePct: 100, passCount: 30, passRatePct: 100,
        dimensionAveragesPct: Object.fromEntries(DIMENSIONS.map((d) => [d, 100])) as Record<(typeof DIMENSIONS)[number], number>,
        dimensionFloorOk: true,
        cellResults: REQUIRED_CELLS.map((cell) => ({ cell, n: 2, pct: 100 })),
        cellFloorOk: true, criticalsAllPassed: true, entailmentFloorOk: true, allScored: true,
      };
      const verdict = evaluateGate({
        development: perfect, heldout: perfect, deterministicSuitePassed: true,
        adversarialUnsupportedTreatmentPct: 100, certificationDefects: [],
        provenance: { provider: "scripted", canCertify: false, isReleaseCandidate: false },
      });
      return verdict.verdict === "HOLD";
    })(),
  );

  group("Anthropic → Responses translation");
  const plain = normaliseAnthropic({
    stop_reason: "end_turn",
    content: [{ type: "text", text: "the analysis" }],
    usage: { input_tokens: 10, output_tokens: 5 },
  });
  invariant("ordinary text arrives as output_text", payloadText(plain), "the analysis");
  invariant("usage is carried across", plain.usage?.total_tokens, 15);

  const structured = normaliseAnthropic({
    stop_reason: "tool_use",
    content: [{ type: "tool_use", name: "plan", input: { findings: [], insufficient: false } }],
  });
  invariant(
    "a forced tool call becomes the JSON the caller parses",
    payloadText(structured),
    '{"findings":[],"insufficient":false}',
  );

  group("failure states survive translation — the point of the adapter");
  const truncated = normaliseAnthropic({
    stop_reason: "max_tokens",
    content: [{ type: "text", text: "a brief cut off mid-sen" }],
  });
  const truncatedVerdict = interpretSynthesisPayload(truncated);
  invariantTrue("a truncated brief is reported as insufficient", truncatedVerdict.insufficient);
  invariantTrue("a truncated brief asserts nothing", truncatedVerdict.findings.length === 0);
  invariantTrue("a truncated brief is not recorded as a refusal", !truncatedVerdict.refused);
  invariantTrue(
    "the truncation reason explains the budget, not a shortage of law",
    /output budget/i.test(truncatedVerdict.insufficientReason ?? ""),
  );

  const refused = normaliseAnthropic({ stop_reason: "refusal", content: [] });
  const refusedVerdict = interpretSynthesisPayload(refused);
  invariantTrue("a refusal is reported as a refusal", refusedVerdict.refused);
  invariantTrue("a refusal asserts nothing", refusedVerdict.findings.length === 0);

  const errored = normaliseAnthropic({ error: { message: "overloaded" } });
  invariant("a provider error is carried, not swallowed", errored.error?.message, "overloaded");
  invariantTrue("a provider error yields no output blocks", (errored.output ?? []).length === 0);

  group("a usable brief still parses end to end");
  const good = normaliseAnthropic({
    stop_reason: "end_turn",
    content: [
      {
        type: "text",
        text: JSON.stringify({
          findings: [{ text: "The rule applies.", sourceIds: ["s1"], adverse: false }],
          insufficient: false,
        }),
      },
    ],
  });
  const goodVerdict = interpretSynthesisPayload(good);
  invariant("findings survive the translation", goodVerdict.findings.length, 1);
  invariantTrue("a usable brief is not marked insufficient", !goodVerdict.insufficient);
  invariantTrue("a usable brief is not marked refused", !goodVerdict.refused);
}
