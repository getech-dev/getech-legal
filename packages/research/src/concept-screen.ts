// Does this doctrine actually arise in this matter?
//
// Concepts are detected by keyword. That is fast and deterministic, and it is
// also literal: a premises-liability plan that listed "surveillance, inspection
// and cleaning records" among the evidence relevant to NOTICE activated the
// evidence-preservation-spoliation concept, because "inspection records" was a
// trigger. Nothing had been destroyed. Four New York spoliation decisions were
// then resolved by identity into a Texas slip-and-fall run, spending scarce
// CourtListener calls the citation graph afterwards did not have.
//
// Tightening triggers helps but cannot close this: the same words legitimately
// appear in matters where the doctrine IS at issue, and the difference is
// context, not vocabulary. So one small model call reads the matter and says
// which of the detected doctrines a lawyer would actually research.
//
// It runs before any retrieval, so a dropped concept costs nothing downstream.

import { callModel } from "./model";

export type ConceptScreen = {
  kept: string[];
  dropped: string[];
  /** False when the screen did not run — every concept is kept unchanged. */
  screened: boolean;
};

const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["atIssue"],
  properties: {
    atIssue: { type: "array", items: { type: "string" } },
  },
} as const;

const INSTRUCTIONS = `You decide which legal doctrines a research plan should actually spend effort on.

You are given a matter, the issues confirmed for it, and a list of candidate doctrine identifiers detected by keyword matching. Return only the identifiers a competent lawyer would genuinely research for THIS matter.

Keyword detection is literal and over-fires. A matter that merely mentions a kind of evidence — inspection records, CCTV, emails — does not raise a preservation or spoliation doctrine unless something was lost, destroyed, altered or withheld. A matter that names a jurisdiction in passing does not raise that jurisdiction's specialised doctrines.

Keep a doctrine when the matter turns on it, or when a competent lawyer would have to address it to answer the issues. Drop it when it was matched on vocabulary alone. When genuinely unsure, KEEP it: dropping a live doctrine is far worse than researching one that turns out to be marginal.

Return identifiers exactly as given. Do not invent identifiers.`;

/**
 * Filter detected concepts to those genuinely in play.
 *
 * Fails OPEN in every direction — no provider, a model error, an unparseable
 * reply, or a reply that keeps nothing all return the original list. A screen
 * that cannot run must never be the reason a matter loses its doctrine.
 */
export async function screenConcepts(
  concepts: readonly string[],
  matter: string,
  issues: readonly string[],
  signal?: AbortSignal,
): Promise<ConceptScreen> {
  const unchanged: ConceptScreen = { kept: [...concepts], dropped: [], screened: false };
  // Nothing to choose between, and nothing to spend a call on.
  if (concepts.length < 2) return unchanged;

  try {
    const result = await callModel({
      purpose: "alignment",
      instructions: INSTRUCTIONS,
      input: [{
        role: "user",
        content: [{
          type: "input_text",
          text: JSON.stringify({
            matter: matter.slice(0, 4_000),
            issues: issues.slice(0, 12).map((issue) => issue.slice(0, 600)),
            candidateDoctrines: concepts,
          }),
        }],
      }],
      maxOutputTokens: 700,
      effort: "low",
      jsonSchema: { name: "concept_screen", schema: SCHEMA },
      timeoutMs: 20_000,
      signal,
    });
    if (!result.ok) return unchanged;
    const text = outputText(result.payload);
    if (!text) return unchanged;
    const parsed = JSON.parse(text) as { atIssue?: unknown };
    if (!Array.isArray(parsed.atIssue)) return unchanged;

    // Only ever a subset of what was detected: the model cannot add doctrine.
    const allowed = new Set(concepts);
    const kept = [...new Set(
      parsed.atIssue.filter((id): id is string => typeof id === "string" && allowed.has(id)),
    )];
    if (kept.length === 0) return unchanged;
    return { kept, dropped: concepts.filter((id) => !kept.includes(id)), screened: true };
  } catch {
    return unchanged;
  }
}

/** The model's text, wherever this provider's response shape puts it. */
function outputText(payload: unknown): string {
  const value = payload as {
    output_text?: unknown;
    output?: Array<{ content?: Array<{ text?: unknown }> }>;
    content?: Array<{ text?: unknown }>;
  };
  if (typeof value?.output_text === "string" && value.output_text.trim()) return value.output_text;
  const fromOutput = value?.output
    ?.flatMap((item) => item.content ?? [])
    .map((part) => (typeof part.text === "string" ? part.text : ""))
    .join("");
  if (fromOutput?.trim()) return fromOutput;
  const fromContent = value?.content
    ?.map((part) => (typeof part.text === "string" ? part.text : ""))
    .join("");
  return fromContent?.trim() ?? "";
}
