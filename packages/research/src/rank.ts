// Passage selection: turn a 240,000-character opinion into the few hundred
// words that actually answer the question.
//
// Feeding whole documents to the model is not an option (a single CourtListener
// opinion measured 242,874 characters), and feeding titles is what produced
// "insufficient" answers. So documents are chunked, chunks are scored against
// the expanded query, and only the best survive — each one still carrying the
// id of the source it came from, so citation and the closed-universe rule are
// untouched.
//
// Scoring is BM25: classic lexical relevance, computed in-repo. No API, no key,
// no per-query cost, no added latency. It relies on the question and the source
// sharing vocabulary, which is exactly what `expand.ts` exists to guarantee.

import { contentWords } from "./expand";

export type Chunk = {
  sourceId: string;
  text: string;
  /** Character offset in the original document — lets a citation point at a place. */
  start: number;
};

export type ScoredChunk = Chunk & { score: number };

const CHUNK_CHARS = 1_200;
const CHUNK_OVERLAP = 200;

// BM25 constants. k1 controls term-frequency saturation, b the length
// normalisation; these are the standard defaults and there is no reason to
// tune them without a relevance test set to tune against.
const K1 = 1.5;
const B = 0.75;

/**
 * Split on paragraph boundaries where possible, so a chunk is a readable unit
 * rather than a slice through the middle of a sentence.
 */
export function chunkDocument(sourceId: string, text: string): Chunk[] {
  const clean = text.replace(/\r\n/g, "\n").replace(/[ \t]+/g, " ").trim();
  if (!clean) return [];
  if (clean.length <= CHUNK_CHARS) return [{ sourceId, text: clean, start: 0 }];

  const chunks: Chunk[] = [];
  let cursor = 0;
  while (cursor < clean.length) {
    let end = Math.min(cursor + CHUNK_CHARS, clean.length);
    if (end < clean.length) {
      // Prefer a paragraph break, then a sentence end, then wherever we landed.
      const window = clean.slice(cursor, end);
      const para = window.lastIndexOf("\n\n");
      const sentence = window.lastIndexOf(". ");
      const cut = para > CHUNK_CHARS * 0.5 ? para : sentence > CHUNK_CHARS * 0.5 ? sentence + 1 : -1;
      if (cut > 0) end = cursor + cut;
    }
    const slice = clean.slice(cursor, end).trim();
    if (slice) chunks.push({ sourceId, text: slice, start: cursor });
    if (end >= clean.length) break;
    cursor = Math.max(end - CHUNK_OVERLAP, cursor + 1);
  }
  return chunks;
}

/** BM25 over the chunk collection. Returns chunks sorted best first. */
export function rankChunks(chunks: Chunk[], queryTerms: string[]): ScoredChunk[] {
  if (chunks.length === 0 || queryTerms.length === 0) {
    return chunks.map((c) => ({ ...c, score: 0 }));
  }

  const tokenised = chunks.map((c) => contentWords(c.text));
  // contentWords dedupes, which would throw away term frequency — recount raw.
  const counts = chunks.map((c) => {
    const map = new Map<string, number>();
    for (const word of c.text.toLowerCase().replace(/[^a-z0-9\s§-]/g, " ").split(/\s+/)) {
      if (word.length < 3) continue;
      map.set(word, (map.get(word) ?? 0) + 1);
    }
    return map;
  });

  const lengths = counts.map((m) => [...m.values()].reduce((a, b) => a + b, 0));
  const avgLength = lengths.reduce((a, b) => a + b, 0) / lengths.length || 1;

  const docFreq = new Map<string, number>();
  for (const term of queryTerms) {
    let n = 0;
    for (const map of counts) if (map.has(term)) n++;
    docFreq.set(term, n);
  }

  const N = chunks.length;
  const scored = chunks.map((chunk, i) => {
    let score = 0;
    for (const term of queryTerms) {
      const tf = counts[i].get(term) ?? 0;
      if (tf === 0) continue;
      const df = docFreq.get(term) ?? 0;
      // +1 inside the log keeps idf positive even for a term in every chunk.
      const idf = Math.log(1 + (N - df + 0.5) / (df + 0.5));
      const norm = tf * (K1 + 1);
      const denom = tf + K1 * (1 - B + (B * lengths[i]) / avgLength);
      score += idf * (norm / denom);
    }
    return { ...chunk, score };
  });

  void tokenised;
  return scored.sort((a, b) => b.score - a.score);
}

/**
 * Best passages for one document, in reading order.
 *
 * Reading order matters: a lawyer reading the excerpt should see the section
 * unfold as it does on the page, not as the ranker happened to order it.
 */
export function bestPassages(
  chunks: Chunk[],
  queryTerms: string[],
  opts: { maxPassages?: number; maxChars?: number } = {},
): { text: string; matched: boolean } {
  const maxPassages = opts.maxPassages ?? 3;
  const maxChars = opts.maxChars ?? 1_800;

  const ranked = rankChunks(chunks, queryTerms);
  const scoring = ranked.filter((c) => c.score > 0);
  // Nothing matched: the document is in the set but does not speak to the
  // question. Fall back to its opening, which at least identifies it.
  const chosen = (scoring.length > 0 ? scoring : ranked).slice(0, maxPassages);

  const inOrder = [...chosen].sort((a, b) => a.start - b.start);
  let out = "";
  for (const passage of inOrder) {
    const separator = out ? " […] " : "";
    if (out.length + separator.length + passage.text.length > maxChars) {
      const room = maxChars - out.length - separator.length;
      if (room > 200) out += separator + passage.text.slice(0, room).trim();
      break;
    }
    out += separator + passage.text;
  }

  return { text: out.trim(), matched: scoring.length > 0 };
}
