// Query-term extraction shared by the UK and European adapters.
//
// The US and Canadian adapters each carry their own copy with a corpus-tuned
// stop list. These four search very different repositories but want exactly the
// same shape of input — the distinctive words of the question, longest first —
// so they share one implementation rather than four near-identical ones.

const STOP = new Set([
  "what", "when", "does", "will", "with", "from", "that", "this", "have",
  "under", "into", "about", "there", "their", "would", "could", "should",
  "case", "cases", "law", "laws", "legal", "court", "courts", "statute",
  "statutes", "regulation", "regulations", "must", "which", "whether",
  "where", "been", "such", "than", "then", "they", "them", "were", "being",
]);

/**
 * The distinctive words of a question, ordered longest-first so callers that
 * can only afford one or two terms take the most specific ones. Longer words
 * are a crude but reliable proxy for specificity: "insolvency" beats "lease".
 */
export function queryTerms(query: string, extraStop: readonly string[] = []): string[] {
  const stop = extraStop.length > 0 ? new Set([...STOP, ...extraStop]) : STOP;
  const seen = new Set<string>();
  const out: string[] = [];
  for (const word of query
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, " ")
    .split(/\s+/)) {
    if (word.length <= 3 || stop.has(word) || seen.has(word)) continue;
    seen.add(word);
    out.push(word);
  }
  return out.sort((a, b) => b.length - a.length);
}

/** How many query terms land in a passage. `weight` scales titles above body text. */
export function scoreText(text: string, terms: readonly string[], weight = 1): number {
  const lower = text.toLowerCase();
  return terms.reduce((score, term) => score + (lower.includes(term) ? weight : 0), 0);
}

/** Tags out, entities decoded, whitespace collapsed. */
export function stripTags(fragment: string): string {
  return decodeEntities(fragment.replace(/<[^>]+>/g, " "))
    .replace(/\s+/g, " ")
    .trim();
}

export function decodeEntities(s: string): string {
  return (
    s
      // Judgments are full of curly quotes and ellipses as numeric entities, so
      // decode the whole numeric range rather than a list of favourites — an
      // undecoded &#8220; in an excerpt is an undecoded &#8220; in the evidence
      // block the model reads.
      .replace(/&#(\d{1,7});/g, (_, code: string) => safeCodePoint(Number(code)))
      .replace(/&#[xX]([0-9a-fA-F]{1,6});/g, (_, hex: string) => safeCodePoint(parseInt(hex, 16)))
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'")
      .replace(/&rsquo;/g, "’")
      .replace(/&lsquo;/g, "‘")
      .replace(/&ldquo;/g, "“")
      .replace(/&rdquo;/g, "”")
      .replace(/&hellip;/g, "…")
      .replace(/&mdash;/g, "—")
      .replace(/&ndash;/g, "–")
      .replace(/&nbsp;/g, " ")
      .replace(/&amp;/g, "&")
  );
}

function safeCodePoint(code: number): string {
  if (!Number.isFinite(code) || code <= 0 || code > 0x10ffff) return "";
  try {
    return String.fromCodePoint(code);
  } catch {
    return "";
  }
}

/**
 * How much of a document a provider may contribute to the evidence block.
 *
 * Matched deliberately to the defaults of the OTHER `bestPassages`, in
 * `../rank.ts`, which the engine uses when it deepens a source. Those two
 * budgets were 700 and 1,800 characters, so the same authority carried two and
 * a half times more text depending on which code path reached it — a provider
 * that returned its own passages was silently penalised against one that left
 * the work to the engine. One constant, one budget.
 */
export const PASSAGE_BUDGET = { take: 3, maxChars: 1_800 } as const;

/**
 * The passages of a document that actually answer the question: score each
 * candidate, keep the best few, and cap the result so one long recital cannot
 * crowd the evidence block.
 */
export function bestPassages(
  passages: readonly string[],
  terms: readonly string[],
  opts: { take?: number; maxChars?: number } = {},
): string {
  const { take = PASSAGE_BUDGET.take, maxChars = PASSAGE_BUDGET.maxChars } = opts;
  const ranked = passages
    .map((text) => ({ text, score: scoreText(text, terms) }))
    .filter((p) => p.score > 0 && p.text.length > 60)
    .sort((a, b) => b.score - a.score)
    .slice(0, take);
  if (ranked.length === 0) return "";
  return ranked.map((p) => p.text).join(" … ").slice(0, maxChars);
}
