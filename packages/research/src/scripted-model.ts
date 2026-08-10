// A deterministic stand-in for a language model, so the pipeline can be run
// end to end with no credential and no spend.
//
// WHAT THIS IS FOR. Everything between retrieval and the finished memo —
// evidence selection, synthesis parsing, closed-universe citation verification,
// memo assembly, caveat placement, artifact hashing, scoring arithmetic — is
// model-independent, but none of it can be exercised without SOMETHING
// answering the model call. This answers, in schema-valid form, grounded in the
// evidence it was actually given.
//
// WHAT THIS IS NOT, AND THE DISTINCTION IS LOAD-BEARING. It does no legal
// reasoning whatsoever. It restates retrieved text and cites the source it came
// from. A run against it proves the plumbing carries evidence to a memo without
// losing or inventing citations; it proves NOTHING about whether the analysis
// is legally sound. `activeProvider() === "scripted"` therefore sets
// `validatesReleaseCandidate: false` on every artifact, and the readiness gate
// refuses to treat a scripted run as certification.
//
// It must also never become the accidental default: `RESEARCH_MODEL_PROVIDER`
// has to name it explicitly, and the engine prints that it is in use.

import type { ModelPayload, ModelRequest } from "./model";

/** Source ids as `evidenceBlock` writes them, in the order presented. */
function sourceIdsFrom(input: string): string[] {
  return [...input.matchAll(/^id: (\S+)$/gm)].map((match) => match[1]);
}

/** The excerpt belonging to a given id, so a finding can quote its own source. */
function excerptFor(input: string, id: string): string {
  const block = input.split("\n---\n").find((part) => part.includes(`id: ${id}`));
  if (!block) return "";
  const marker = block.indexOf("excerpt: ");
  return marker === -1 ? "" : block.slice(marker + "excerpt: ".length).trim();
}

/** First whole sentence, as an exact span of the excerpt — never paraphrased. */
function firstSentence(text: string, max = 240): string {
  const trimmed = text.replace(/\s+/g, " ").trim();
  if (!trimmed) return "";
  const stop = trimmed.slice(0, max).lastIndexOf(". ");
  return stop > 40 ? trimmed.slice(0, stop + 1) : trimmed.slice(0, max);
}

function wrap(text: string): ModelPayload {
  return {
    status: "completed",
    output: [{ type: "message", content: [{ type: "output_text", text }] }],
    usage: { input_tokens: 0, output_tokens: 0, total_tokens: 0 },
  };
}

function alignmentReply(input: string): ModelPayload {
  const parsed = JSON.parse(input) as {
    instruction?: string;
    userSelectedJurisdictions?: string[];
    currentDate?: string;
  };
  const instruction = parsed.instruction ?? "";
  // Issues are derived from the instruction's own research asks, so coverage
  // and retrieval have something real to work with. No legal judgment is
  // applied — this is sentence-splitting, not issue spotting.
  const asks = instruction
    .split(/(?:\.|;)\s+/)
    .map((part) => part.trim())
    .filter((part) => /research|whether|what|how|liability|claim|defence|defense|deadline|remedy/i.test(part))
    .slice(0, 4);
  const issues = (asks.length > 0 ? asks : [instruction.slice(0, 200)]).map((question, index) => ({
    id: `issue-${index + 1}`,
    question: question.slice(0, 300),
    material: true,
    rationale: "Derived from the instruction by the scripted model; not a legal judgment.",
  }));
  return wrap(
    JSON.stringify({
      understanding: `Scripted stand-in restating the instruction as at ${parsed.currentDate ?? "the run date"}.`,
      jurisdictions: parsed.userSelectedJurisdictions ?? [],
      governingSystems: [],
      forum: null,
      asOfDate: parsed.currentDate ?? null,
      posture: null,
      analysisMode: "advisory",
      facts: [],
      proposedIssues: issues,
      ambiguities: [],
      // Never populated: the scripted model must not be able to introduce an
      // authority, which is the one thing `assertNoIntroducedAuthorities` exists
      // to catch and the one behaviour a stand-in could most easily fake.
      namedAuthorities: [],
      recommendation: "confirm",
      confidence: 0.5,
    }),
  );
}

function synthesisReply(input: string): ModelPayload {
  const ids = sourceIdsFrom(input);
  if (ids.length === 0) {
    return wrap(
      JSON.stringify({
        findings: [],
        insufficient: true,
        insufficientReason: "The scripted model was given no evidence, so it asserted nothing.",
      }),
    );
  }
  // One finding per source, quoting that source and citing only it. This is the
  // shape a real synthesis produces; the words are the authority's own.
  const findings = ids.slice(0, 12).map((id) => ({
    text: `Retrieved authority ${id} states: ${firstSentence(excerptFor(input, id))}`,
    sourceIds: [id],
    adverse: false,
    propositionKind: "governing-rule",
  }));
  return wrap(
    JSON.stringify({
      findings,
      memo: {
        title: "Scripted research note (no legal analysis)",
        paragraphs: findings.map((finding) => [
          { text: finding.text, sourceIds: finding.sourceIds, propositionKind: "governing-rule" },
        ]),
      },
      insufficient: false,
    }),
  );
}

function verificationReply(input: string): ModelPayload {
  const items = JSON.parse(input) as Array<{
    index: number;
    proposition: string;
    citedPassages: Array<{ id: string; text: string }>;
  }>;
  // Supported only where an exact span of a cited passage actually carries the
  // proposition's words. `groundPropositionChecks` re-checks this downstream,
  // so a scripted "supported" that is not a real span is still caught.
  const checks = items.map((item) => {
    const passage = item.citedPassages.find((cited) => cited.text.length > 0);
    const quote = passage ? firstSentence(passage.text) : "";
    const supported = Boolean(quote) && item.proposition.includes(quote.slice(0, 60));
    return {
      index: item.index,
      supported,
      reason: supported
        ? "The cited passage contains the quoted span."
        : "No exact span of the cited passage carries this proposition.",
      supportingQuote: supported ? quote : "",
    };
  });
  return wrap(JSON.stringify({ checks }));
}

/** Answer a model request without a network call or a credential. */
export function scriptedReply(request: ModelRequest): ModelPayload {
  const input = typeof request.input === "string" ? request.input : flatten(request.input);
  switch (request.purpose) {
    case "alignment":
      return alignmentReply(input);
    case "synthesis":
      return synthesisReply(input);
    case "verification":
      return verificationReply(input);
    default:
      return wrap("{}");
  }
}

function flatten(input: unknown): string {
  if (typeof input === "string") return input;
  if (Array.isArray(input)) {
    return input
      .flatMap((item) => {
        const content = (item as { content?: unknown }).content;
        return Array.isArray(content)
          ? content.map((block) => (block as { text?: unknown }).text).filter((t): t is string => typeof t === "string")
          : [];
      })
      .join("\n");
  }
  return JSON.stringify(input);
}
