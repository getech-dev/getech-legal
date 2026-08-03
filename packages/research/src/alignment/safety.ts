import {
  extractCitations,
  type ExtractedCitation,
} from "../cite-extract";

function identity(citation: ExtractedCitation): string {
  const words = citation.instrument
    .normalize("NFKC")
    .toLocaleLowerCase("en")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
  return words.startsWith("the ") ? words.slice(4) : words;
}

const TOKEN_ALIASES = new Map([
  ["s", "section"],
  ["ss", "section"],
  ["sections", "section"],
  ["art", "article"],
  ["arts", "article"],
  ["articles", "article"],
  ["pt", "part"],
]);
const RELATION_WORDS = new Set(["the", "of", "v", "vs", "re", "in", "ex", "parte"]);

function words(value: string): string[] {
  return value
    .normalize("NFKC")
    .toLocaleLowerCase("en")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .split(" ")
    .map((word) => TOKEN_ALIASES.get(word) ?? word)
    .filter((word) => word && !RELATION_WORDS.has(word));
}

function mentionedInInstruction(
  citation: ExtractedCitation,
  userInstruction: string,
): boolean {
  const supplied = new Set(words(userInstruction));
  const candidate = words(citation.instrument);
  return candidate.length > 0 && candidate.every((word) => supplied.has(word));
}

export class AlignmentSafetyError extends Error {
  constructor(
    message: string,
    readonly kind: "unavailable" | "introduced-authority",
  ) {
    super(message);
    this.name = "AlignmentSafetyError";
  }
}

/**
 * Compare already-extracted authority identities.
 *
 * Extraction is probabilistic; the authorization decision is not. Once the
 * extractor identifies an authority, code decides whether that identity was
 * present in the lawyer's instruction.
 */
export function introducedFromExtractions(
  output: readonly ExtractedCitation[],
  userInstruction: readonly ExtractedCitation[],
  rawUserInstruction = "",
): string[] {
  const supplied = new Set(userInstruction.map(identity).filter(Boolean));
  const introduced = new Map<string, string>();
  for (const citation of output) {
    const key = identity(citation);
    if (
      key &&
      !supplied.has(key) &&
      !mentionedInInstruction(citation, rawUserInstruction)
    ) {
      introduced.set(key, citation.raw);
    }
  }
  return [...introduced.values()];
}

/**
 * Fail closed unless the same citation extractor can scan both sides.
 *
 * The alignment model is not allowed to seed retrieval with remembered law.
 * Regex cannot establish that across legal systems, so the shared structured
 * citation extractor reads the instruction and proposed plan. Its output is
 * compared deterministically above. If extraction is unavailable or malformed,
 * alignment stops rather than treating "not checked" as "safe".
 */
export async function assertNoIntroducedAuthorities(
  output: string,
  userInstruction: string,
): Promise<void> {
  const scan = await extractCitations([
    { id: "user-instruction", text: userInstruction },
    { id: "proposed-plan", text: output },
  ]);
  if (!scan.ran) {
    throw new AlignmentSafetyError(
      `Alignment authority safety scan was unavailable: ${scan.detail ?? "unknown reason"}.`,
      "unavailable",
    );
  }

  const introduced = introducedFromExtractions(
    scan.byId.get("proposed-plan") ?? [],
    scan.byId.get("user-instruction") ?? [],
    userInstruction,
  );
  if (introduced.length > 0) {
    throw new AlignmentSafetyError(
      "Alignment output introduced legal authority not supplied by the user.",
      "introduced-authority",
    );
  }
}
