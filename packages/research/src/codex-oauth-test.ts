// TEST-ONLY transport for a bounded development diagnostic using the local
// Codex sign-in. It is deliberately excluded from release certification.

import { readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import type { ModelPayload, ModelReply, ModelRequest } from "./model";

const ENDPOINT = "https://chatgpt.com/backend-api/codex/responses";

function credentials(): { token: string; accountId: string } {
  const authPath = process.env.CODEX_AUTH_FILE || path.join(os.homedir(), ".codex", "auth.json");
  const auth = JSON.parse(readFileSync(authPath, "utf8")) as {
    tokens?: { access_token?: string; account_id?: string };
  };
  const token = auth.tokens?.access_token?.trim();
  const accountId = auth.tokens?.account_id?.trim();
  if (!token || !accountId) throw new Error("The local Codex OAuth sign-in is unavailable.");
  return { token, accountId };
}

function modelForPurpose(purpose: ModelRequest["purpose"]): string {
  return purpose === "citation"
    ? process.env.CODEX_OAUTH_CITATION_MODEL || "gpt-5.6-luna"
    : process.env.CODEX_OAUTH_RESEARCH_MODEL || "gpt-5.6-terra";
}

function codexInput(input: unknown): unknown[] {
  if (Array.isArray(input)) return input;
  const text = typeof input === "string" ? input : JSON.stringify(input);
  return [{ type: "message", role: "user", content: [{ type: "input_text", text }] }];
}

function nonNegative(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? Math.round(value) : 0;
}

function assemble(raw: string): ModelPayload {
  let text = "";
  let finalText = "";
  let status = "completed";
  let incompleteReason: string | undefined;
  let inputTokens = 0;
  let outputTokens = 0;
  let terminal = false;
  let streamError: string | undefined;
  for (const line of raw.split("\n")) {
    if (!line.startsWith("data:")) continue;
    const encoded = line.slice(5).trim();
    if (!encoded || encoded === "[DONE]") continue;
    let event: Record<string, unknown>;
    try { event = JSON.parse(encoded) as Record<string, unknown>; } catch { continue; }
    const type = typeof event.type === "string" ? event.type : "";
    if (type === "response.output_text.delta" && typeof event.delta === "string") {
      text += event.delta;
      continue;
    }
    if (type === "response.completed" || type === "response.incomplete") {
      terminal = true;
      status = type === "response.incomplete" ? "incomplete" : "completed";
      const response = event.response as Record<string, unknown> | undefined;
      const usage = response?.usage as Record<string, unknown> | undefined;
      inputTokens = nonNegative(usage?.input_tokens);
      outputTokens = nonNegative(usage?.output_tokens);
      const details = response?.incomplete_details as Record<string, unknown> | undefined;
      if (typeof details?.reason === "string") incompleteReason = details.reason;
      const output = Array.isArray(response?.output) ? response.output : [];
      finalText = output.flatMap((item) => {
        const content = (item as { content?: unknown }).content;
        return Array.isArray(content) ? content : [];
      }).map((block) => (block as { text?: unknown }).text)
        .filter((value): value is string => typeof value === "string").join("\n");
      continue;
    }
    if (type === "response.failed" || type === "error") {
      const response = event.response as Record<string, unknown> | undefined;
      const error = (response?.error ?? event.error) as Record<string, unknown> | undefined;
      streamError = typeof error?.message === "string" ? error.message : "Codex stream failed.";
    }
  }
  if (streamError) return { error: { message: streamError } };
  if (!terminal) return { error: { message: "Codex stream ended without a terminal response." } };
  return {
    status,
    ...(status === "incomplete" ? { incomplete_details: { reason: incompleteReason || "unknown" } } : {}),
    output: [{ type: "message", content: [{ type: "output_text", text: text || finalText }] }],
    usage: { input_tokens: inputTokens, output_tokens: outputTokens, total_tokens: inputTokens + outputTokens },
  };
}

export async function callCodexOAuthTest(request: ModelRequest): Promise<ModelReply> {
  if (process.env.READINESS_ALLOW_CODEX_OAUTH_TEST !== "1") {
    throw new Error("Codex OAuth testing requires READINESS_ALLOW_CODEX_OAUTH_TEST=1.");
  }
  const { token, accountId } = credentials();
  const model = modelForPurpose(request.purpose);
  const body = {
    model,
    instructions: `${request.instructions}\n\nKeep the response within approximately ${request.maxOutputTokens} tokens.`,
    input: codexInput(request.input),
    stream: true,
    store: false,
    ...(request.jsonSchema ? {
      text: { format: { type: "json_schema", name: request.jsonSchema.name, strict: true, schema: request.jsonSchema.schema } },
    } : {}),
  };
  const response = await fetch(ENDPOINT, {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "chatgpt-account-id": accountId,
      "OpenAI-Beta": "responses=experimental",
      originator: "codex_cli_rs",
      "content-type": "application/json",
      session_id: crypto.randomUUID(),
    },
    body: JSON.stringify(body),
    signal: request.signal
      ? AbortSignal.any([request.signal, AbortSignal.timeout(request.timeoutMs)])
      : AbortSignal.timeout(request.timeoutMs),
  });
  if (!response.ok) {
    const detail = (await response.text().catch(() => "")).slice(0, 300);
    return { ok: false, httpStatus: response.status, payload: { error: { message: detail || `Codex OAuth HTTP ${response.status}` } }, model };
  }
  const payload = assemble(await response.text());
  return { ok: !payload.error, httpStatus: payload.error ? 502 : 200, payload, model };
}
