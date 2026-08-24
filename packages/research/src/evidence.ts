// What counts as an authority you can actually use.
//
// A retrieved record is not evidence. CourtListener currently returns opinions
// with an empty excerpt, and govinfo returns section headings as their own
// "excerpt" ("Trustee", 7 characters). Counting those toward a headline figure
// makes the research look stronger than it is — the exact opposite of what this
// product sells. So the count that gets shown is the count with usable text,
// and everything else is reported honestly as retrieved-but-empty.

import type { LegalSource } from "./types";

/**
 * A genuine passage of law runs longer than a heading. This floor is a
 * judgement call, not a standard — it exists to separate "the model has
 * something to reason from" from "the model has a title".
 */
export const MIN_USABLE_EXCERPT = 120;

/** True when the source carries text a model could actually reason from. */
export function isSubstantive(source: LegalSource): boolean {
  const excerpt = (source.excerpt ?? "").trim();
  if (excerpt.length < MIN_USABLE_EXCERPT) return false;
  if (["snippet", "metadata-only"].includes(source.textCompleteness ?? "")) return false;
  // CourtListener search snippets are retrieval metadata, not enough of an
  // opinion to support a legal proposition. Full-text deepening produces a
  // passage above this bound; when that endpoint is unavailable, do not let a
  // 200-character keyword window masquerade as reasoned authority.
  if (source.provider === "courtlistener" && excerpt.length <= 700) return false;
  // An "excerpt" that merely repeats the title is a heading, not a passage.
  if (excerpt === source.title.trim()) return false;
  return true;
}

export function splitByUsableText(sources: LegalSource[]): {
  substantive: LegalSource[];
  thin: LegalSource[];
} {
  const substantive: LegalSource[] = [];
  const thin: LegalSource[] = [];
  for (const source of sources) {
    (isSubstantive(source) ? substantive : thin).push(source);
  }
  return { substantive, thin };
}

/** Per-provider tallies, so each sweep row can report its own honest number. */
export function usableByProvider(sources: LegalSource[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const source of sources) {
    if (!isSubstantive(source)) continue;
    counts.set(source.provider, (counts.get(source.provider) ?? 0) + 1);
  }
  return counts;
}
