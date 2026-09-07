// One way in and out of a language model, so the engine is not welded to a
// single vendor's outage, price, or terms.
//
// WHY THE NORMALISED SHAPE IS OPENAI'S. The engine already parses the OpenAI
// Responses payload, and `interpretSynthesisPayload` — the function that
// decides whether a brief was refused, truncated, or usable — is covered by
// invariants written against that shape. Translating Anthropic INTO it means
// those invariants keep testing the thing that actually runs, instead of being
// rewritten to match a new abstraction and quietly losing their grip. The
// alternative (a third neutral shape) would have made every existing check a
// test of adapter code rather than of engine behaviour.
//
// WHAT THIS IS NOT. It is not a compatibility layer for arbitrary requests. It
// carries exactly what the three call sites need — system instructions, one
// user input, an output budget, a reasoning effort, and optionally a strict
// JSON schema — because a narrow surface is one that can be verified.
//
// CREDENTIALS. Each provider reads its own API key from the environment.
// Subscription/OAuth tokens (`sk-ant-oat…`, session tokens) are NOT API
// credentials and are refused on sight: they are issued for Claude's own
// applications, and using one as a product backend credential is outside what
// that credential permits. This check exists so the boundary is enforced by the
// code rather than remembered by whoever is configuring a deployment.

export type ModelPurpose = "alignment" | "synthesis" | "verification" | "citation";
export type ModelEffort = "low" | "medium" | "high";
export type ModelProvider = "openai" | "anthropic" | "scripted" | "codex-oauth-test";

/** The OpenAI Responses payload shape, which is also this module's output. */
export type ModelPayload = {
  status?: string;
  incomplete_details?: { reason?: string };
  error?: { message?: string };
  output?: Array<{
    type?: string;
    action?: { type?: string; sources?: Array<{ url?: string }> };
    content?: Array<{ type?: string; text?: string; refusal?: string }>;
  }>;
  usage?: { input_tokens?: number; output_tokens?: number; total_tokens?: number };
};

export type ModelRequest = {
  purpose: ModelPurpose;
  instructions: string;
  /** A plain string, or OpenAI-style input blocks passed through untouched. */
  input: unknown;
  maxOutputTokens: number;
  effort: ModelEffort;
  /** Strict structured output. Both providers enforce it, by different means. */
  jsonSchema?: { name: string; schema: unknown };
  /**
   * Let the model run the provider's own hosted web search before answering.
   *
   * OpenAI only, and deliberately so. Anthropic's structured output is a FORCED
   * single tool call (tool_choice pins the schema tool), which leaves the model
   * no turn in which to call a server tool. Rather than silently return prose
   * where the caller demanded JSON, the Anthropic path ignores this flag and
   * webSearchAvailable() reports false so the caller can skip the lane instead
   * of paying for a search that never happened.
   */
  webSearch?: boolean;
  signal?: AbortSignal;
  timeoutMs: number;
};

export type ModelReply = { ok: boolean; httpStatus: number; payload: ModelPayload; model: string };

export type ModelUsageEntry = {
  purpose: ModelPurpose;
  model: string;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
};

let measuredUsage: ModelUsageEntry[] = [];

export function resetModelUsage(): void {
  measuredUsage = [];
}

export function modelUsageSnapshot(): ModelUsageEntry[] {
  return measuredUsage.map((entry) => ({ ...entry }));
}

function recordModelUsage(request: ModelRequest, reply: ModelReply): void {
  const usage = reply.payload.usage;
  const inputTokens = usage?.input_tokens ?? 0;
  const outputTokens = usage?.output_tokens ?? 0;
  measuredUsage.push({
    purpose: request.purpose,
    model: reply.model,
    inputTokens,
    outputTokens,
    totalTokens: usage?.total_tokens ?? inputTokens + outputTokens,
  });
  const ceiling = Number(process.env.READINESS_OAUTH_MAX_TOKENS || 0);
  if (activeProvider() === "codex-oauth-test" && Number.isFinite(ceiling) && ceiling > 0) {
    const spent = measuredUsage.reduce((sum, entry) => sum + entry.totalTokens, 0);
    if (spent > ceiling) throw new Error(`Codex OAuth pilot token ceiling exceeded (${spent} > ${ceiling}).`);
  }
}

const OPENAI_RESPONSES = "https://api.openai.com/v1/responses";
const ANTHROPIC_MESSAGES = "https://api.anthropic.com/v1/messages";
const ANTHROPIC_VERSION = "2023-06-01";

/**
 * Anthropic's extended-thinking budget, in output tokens, per effort level.
 * The floor of 1024 is the API's own minimum; below it thinking is refused
 * rather than reduced.
 */
const THINKING_BUDGET: Record<ModelEffort, number> = { low: 0, medium: 2_048, high: 8_192 };

export function activeProvider(): ModelProvider {
  const configured = (process.env.RESEARCH_MODEL_PROVIDER || "openai").trim().toLowerCase();
  if (configured !== "openai" && configured !== "anthropic" && configured !== "scripted" && configured !== "codex-oauth-test") {
    throw new Error(
      `RESEARCH_MODEL_PROVIDER is "${configured}" — expected "openai", "anthropic", "scripted", or "codex-oauth-test".`,
    );
  }
  return configured;
}

/**
 * Whether this provider's output can support a release claim.
 *
 * `scripted` does no reasoning, so a run against it tests plumbing only. The
 * readiness gate reads this rather than string-matching a provider name, so a
 * future stand-in cannot be added without answering the same question.
 */
export function providerCanCertify(provider = activeProvider()): boolean {
  return provider !== "scripted" && provider !== "codex-oauth-test";
}

const OPENAI_MODELS: Record<ModelPurpose, () => string> = {
  alignment: () => process.env.OPENAI_ALIGNMENT_MODEL || "gpt-5.6-terra",
  synthesis: () => process.env.OPENAI_RESEARCH_MODEL || "gpt-5.6-terra",
  verification: () =>
    process.env.OPENAI_VERIFICATION_MODEL || process.env.OPENAI_RESEARCH_MODEL || "gpt-5.6-terra",
  citation: () => process.env.OPENAI_CITATION_MODEL || "gpt-5.6-luna",
};

const ANTHROPIC_MODELS: Record<ModelPurpose, () => string> = {
  alignment: () => process.env.ANTHROPIC_ALIGNMENT_MODEL || "claude-sonnet-5",
  synthesis: () => process.env.ANTHROPIC_RESEARCH_MODEL || "claude-sonnet-5",
  verification: () =>
    process.env.ANTHROPIC_VERIFICATION_MODEL || process.env.ANTHROPIC_RESEARCH_MODEL || "claude-sonnet-5",
  citation: () => process.env.ANTHROPIC_CITATION_MODEL || "claude-haiku-4-5-20251001",
};

export function modelFor(purpose: ModelPurpose, provider = activeProvider()): string {
  if (provider === "scripted") return `scripted-${purpose}`;
  if (provider === "codex-oauth-test") {
    return purpose === "citation"
      ? process.env.CODEX_OAUTH_CITATION_MODEL || "gpt-5.6-luna"
      : process.env.CODEX_OAUTH_RESEARCH_MODEL || "gpt-5.6-terra";
  }
  return provider === "anthropic" ? ANTHROPIC_MODELS[purpose]() : OPENAI_MODELS[purpose]();
}

/** Every model identifier this configuration would use, for a run fingerprint. */
export function modelFingerprint(): Record<string, string> {
  const provider = activeProvider();
  return {
    provider,
    alignment: modelFor("alignment", provider),
    synthesis: modelFor("synthesis", provider),
    verification: modelFor("verification", provider),
    citation: modelFor("citation", provider),
  };
}

/**
 * A credential that is an API key rather than a subscription/OAuth token.
 *
 * Anthropic issues `sk-ant-api…` for programmatic use and `sk-ant-oat…` /
 * session tokens for its own applications. Only the first may be used here, and
 * the refusal names the reason so a misconfiguration is not mistaken for an
 * outage.
 */
export function apiCredential(provider: ModelProvider): string {
  if (provider === "scripted") return "scripted";
  if (provider === "anthropic") {
    const key = process.env.ANTHROPIC_API_KEY;
    if (!key) throw new Error("ANTHROPIC_API_KEY is not configured.");
    if (/^sk-ant-(?:oat|sid)/i.test(key)) {
      throw new Error(
        "ANTHROPIC_API_KEY holds a Claude subscription/OAuth token, which is not an API " +
          "credential and cannot authenticate a backend service. Use an API key (sk-ant-api…).",
      );
    }
    return key;
  }
  const key = process.env.OPENAI_API_KEY;
  if (!key) throw new Error("OPENAI_API_KEY is not configured.");
  return key;
}

function timeoutSignal(request: ModelRequest): AbortSignal {
  const timeout = AbortSignal.timeout(request.timeoutMs);
  return request.signal ? AbortSignal.any([request.signal, timeout]) : timeout;
}

/** Anthropic wants one user string; OpenAI input blocks are flattened to it. */
function inputAsText(input: unknown): string {
  if (typeof input === "string") return input;
  if (Array.isArray(input)) {
    return input
      .flatMap((item) => {
        const content = (item as { content?: unknown }).content;
        if (typeof content === "string") return [content];
        if (!Array.isArray(content)) return [];
        return content
          .map((block) => (block as { text?: unknown }).text)
          .filter((text): text is string => typeof text === "string");
      })
      .join("\n");
  }
  return JSON.stringify(input);
}

type AnthropicPayload = {
  stop_reason?: string;
  model?: string;
  error?: { message?: string };
  content?: Array<{ type?: string; text?: string; input?: unknown; name?: string }>;
  usage?: { input_tokens?: number; output_tokens?: number };
};

/**
 * Anthropic Messages → the Responses shape.
 *
 * Three mappings carry meaning the engine acts on, and each is deliberate:
 *   · a `tool_use` block IS the structured output, so its `input` object is
 *     serialised into the text the caller parses;
 *   · `stop_reason: "max_tokens"` becomes `status: "incomplete"` with the
 *     reason string the engine already matches on, so a truncated brief is
 *     reported as truncated rather than served as a short one;
 *   · `stop_reason: "refusal"` becomes a refusal block, so a declined request
 *     stays distinguishable from an empty one.
 */
export function normaliseAnthropic(payload: AnthropicPayload): ModelPayload {
  if (payload.error) return { error: { message: payload.error.message } };

  const blocks = payload.content ?? [];
  if (payload.stop_reason === "refusal") {
    return {
      status: "completed",
      output: [{ type: "message", content: [{ type: "refusal", refusal: "The model declined this request." }] }],
      usage: {
        input_tokens: payload.usage?.input_tokens ?? 0,
        output_tokens: payload.usage?.output_tokens ?? 0,
        total_tokens: (payload.usage?.input_tokens ?? 0) + (payload.usage?.output_tokens ?? 0),
      },
    };
  }

  const text = blocks
    .map((block) => {
      if (block.type === "tool_use") return JSON.stringify(block.input ?? {});
      if (block.type === "text" && typeof block.text === "string") return block.text;
      return "";
    })
    .filter(Boolean)
    .join("\n");

  return {
    status: payload.stop_reason === "max_tokens" ? "incomplete" : "completed",
    ...(payload.stop_reason === "max_tokens"
      ? { incomplete_details: { reason: "max_output_tokens" } }
      : {}),
    output: [{ type: "message", content: [{ type: "output_text", text }] }],
    usage: {
      input_tokens: payload.usage?.input_tokens ?? 0,
      output_tokens: payload.usage?.output_tokens ?? 0,
      total_tokens: (payload.usage?.input_tokens ?? 0) + (payload.usage?.output_tokens ?? 0),
    },
  };
}

async function callOpenAI(request: ModelRequest): Promise<ModelReply> {
  const model = modelFor(request.purpose, "openai");
  const response = await fetch(OPENAI_RESPONSES, {
    method: "POST",
    headers: { Authorization: `Bearer ${apiCredential("openai")}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model,
      store: false,
      reasoning: { effort: request.effort },
      max_output_tokens: request.maxOutputTokens,
      instructions: request.instructions,
      input: request.input,
      ...(request.webSearch ? {
        tools: [{ type: "web_search" }], tool_choice: "required", max_tool_calls: 6,
        include: ["web_search_call.action.sources"],
      } : {}),
      ...(request.jsonSchema
        ? {
            text: {
              format: {
                type: "json_schema",
                name: request.jsonSchema.name,
                strict: true,
                schema: request.jsonSchema.schema,
              },
            },
          }
        : {}),
    }),
    signal: timeoutSignal(request),
  });
  const payload = (await response.json().catch(() => ({}))) as ModelPayload;
  return { ok: response.ok, httpStatus: response.status, payload, model };
}

async function callAnthropic(request: ModelRequest): Promise<ModelReply> {
  const model = modelFor(request.purpose, "anthropic");
  // Structured output is a forced single-tool call: the schema becomes the
  // tool's input schema, so the model cannot answer in prose when the caller
  // needs JSON.
  const tools = request.jsonSchema
    ? {
        tools: [
          {
            name: request.jsonSchema.name,
            description: "Return the result using exactly this schema.",
            input_schema: request.jsonSchema.schema,
          },
        ],
        tool_choice: { type: "tool", name: request.jsonSchema.name },
      }
    : {};
  // Thinking tokens come out of max_tokens, so the visible-output budget must
  // survive alongside them or a long reasoning pass truncates the answer.
  const budget = THINKING_BUDGET[request.effort];
  const thinking =
    budget >= 1024 && !request.jsonSchema ? { thinking: { type: "enabled", budget_tokens: budget } } : {};
  const maxTokens = request.maxOutputTokens + (thinking.thinking ? budget : 0);

  const response = await fetch(ANTHROPIC_MESSAGES, {
    method: "POST",
    headers: {
      "x-api-key": apiCredential("anthropic"),
      "anthropic-version": ANTHROPIC_VERSION,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model,
      max_tokens: maxTokens,
      system: request.instructions,
      messages: [{ role: "user", content: inputAsText(request.input) }],
      ...tools,
      ...thinking,
    }),
    signal: timeoutSignal(request),
  });
  const raw = (await response.json().catch(() => ({}))) as AnthropicPayload;
  return { ok: response.ok, httpStatus: response.status, payload: normaliseAnthropic(raw), model };
}

/** Call the configured provider and return a payload in the Responses shape. */
/**
 * Whether THIS configuration can actually run a hosted web search.
 *
 * Asked before the lane is entered, not after: a scout that returns nothing
 * because the provider ignored the flag is indistinguishable from a scout that
 * searched and found nothing, and only one of those is a reason to stop asking.
 */
export function webSearchAvailable(provider = activeProvider()): boolean {
  return provider === "openai";
}

/**
 * How many times a transient failure is worth re-attempting.
 *
 * Three total attempts, not more. A run makes many model calls — alignment, the
 * web scout, synthesis, verification, citation extraction — and a per-call
 * retry budget multiplies across all of them, so a generous one turns a bad
 * minute at the provider into a request that hangs for a quarter of an hour.
 */
export const MODEL_ATTEMPTS = 3;
/** Base for exponential backoff. 1s, then 2s, plus jitter. */
const RETRY_BASE_MS = 1_000;

/**
 * Is this failure worth trying again, or is trying again just slower failing?
 *
 * RETRYABLE: the connection broke, or the provider said it was briefly unwell.
 * A 429 is retryable ONLY as a rate limit — see below.
 *
 * NOT RETRYABLE, and the distinction earns its keep:
 *   · 401/403 — a bad credential is bad on the third attempt too.
 *   · 400/422 — the request is malformed; the provider will reject it again.
 *   · a 429 carrying "insufficient_quota" or "no credits". This is the one that
 *     matters. 2026-09-01 the OpenAI balance hit zero and every call returned
 *     429; a retry loop that treats 429 as "wait and try again" would have sat
 *     there backing off against an account that could not recover without a
 *     human adding money. problemFromError already separates billing from rate
 *     limiting by WORDING rather than status, for exactly this reason, and this
 *     follows it.
 */
export function retryableFailure(status: number, body: string): boolean {
  if (/insufficient_quota|no credits|exceeded your current quota|billing/i.test(body)) return false;
  if (status === 429) return true;
  return status >= 500 && status < 600;
}

/** A thrown fetch is a broken connection; an abort is the caller giving up. */
export function retryableThrow(error: unknown): boolean {
  if (error instanceof Error && (error.name === "AbortError" || error.name === "TimeoutError")) {
    // The deadline was the caller's, not the provider's. Retrying would spend
    // time the caller has already declared it does not have.
    return false;
  }
  const message = error instanceof Error ? error.message : String(error);
  return /fetch failed|ECONNRESET|ECONNREFUSED|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|socket hang up|network/i.test(message);
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function callModel(request: ModelRequest): Promise<ModelReply> {
  const provider = activeProvider();
  let reply: ModelReply;
  if (provider === "codex-oauth-test") {
    const { callCodexOAuthTest } = await import("./codex-oauth-test");
    reply = await callCodexOAuthTest(request);
  } else if (provider === "scripted") {
    // Imported lazily so the stand-in is not part of the module graph of a
    // deployment that never asks for it.
    const { scriptedReply } = await import("./scripted-model");
    reply = {
      ok: true,
      httpStatus: 200,
      payload: scriptedReply(request),
      model: modelFor(request.purpose, "scripted"),
    };
  } else {
    // THE RETRY LIVES HERE, not in each caller.
    //
    // Before this, one dropped connection anywhere in a run ended the whole
    // run. Measured 2026-09-01: a New York housing matter died on a bare
    // "fetch failed" after ~5 minutes of alignment and retrieval, having
    // already spent CourtListener calls out of a 300/day allowance, and the
    // only remedy offered to the user was "try again shortly" — which means
    // paying that cost twice. There are six or seven model calls in a run and
    // any one of them could do it.
    //
    // Every caller benefits because none of them has to know: the ones that
    // read `reply.ok` still read it, and now only see a failure that survived
    // three attempts.
    let lastError: unknown;
    for (let attempt = 1; ; attempt += 1) {
      try {
        reply = provider === "anthropic" ? await callAnthropic(request) : await callOpenAI(request);
        if (reply.ok || attempt >= MODEL_ATTEMPTS) break;
        const body = JSON.stringify(reply.payload?.error ?? reply.payload ?? {});
        if (!retryableFailure(reply.httpStatus, body)) break;
      } catch (error) {
        lastError = error;
        if (attempt >= MODEL_ATTEMPTS || !retryableThrow(error)) throw error;
      }
      // Full jitter: a run fires several calls at once, and a fixed backoff
      // would have them all come back in step and collide again.
      const backoff = RETRY_BASE_MS * 2 ** (attempt - 1);
      await sleep(Math.round(backoff * (0.5 + Math.random() / 2)));
      if (request.signal?.aborted) throw lastError ?? new Error("the request was cancelled");
    }
  }
  recordModelUsage(request, reply!);
  return reply!;
}

/** The text a caller should parse, from either provider's normalised payload. */
export function payloadText(payload: ModelPayload): string {
  return (payload.output ?? [])
    .flatMap((item) => item.content ?? [])
    .filter((block) => block.type === "output_text" && typeof block.text === "string")
    .map((block) => block.text!)
    .join("\n")
    .trim();
}
