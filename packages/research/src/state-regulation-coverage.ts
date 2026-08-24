// Which states' administrative regulations are actually in the corpus.
//
// WHY THIS EXISTS. The Open US Law snapshot carries state STATUTES for every
// jurisdiction, but state REGULATIONS come from a separate scrape of each
// state's own portal, and that scrape is partial. A regulation question about a
// state that was never ingested returns nothing — and nothing reads exactly
// like "no such rule exists" when the truth is "we never loaded it". For an
// administrative-law matter that silent hole is the difference between a memo
// and a wrong memo.
//
// Measured against the live table on 2026-08-18: twelve states carry loaded
// regulations. The regulation crawl ran 6-7 August, died on Kansas (killed,
// out of memory, three attempts, zero rows) and never resumed, so this list is
// where a stalled sweep left it, not a finished corpus. Montana — the state
// dev-23 asks about — was never in the queue at all.
//
// This is DECLARED coverage in the same spirit as official-sources.ts: stated
// plainly so a gap is disclosed, never inferred as an absence of law. The list
// is dated because it drifts — the header comment in open-us-law.ts once said
// "Minnesota only" long after eleven more states had loaded, and a stale
// coverage claim is worse than none.

/** States whose regulations are in the corpus. Verified against the table 2026-08-18. */
export const STATES_WITH_LOADED_REGULATIONS: readonly string[] = [
  "wa", "va", "oh", "wi", "mn", "md", "id", "nm", "sc", "ky", "me", "co",
];

export const STATE_REGULATION_COVERAGE_AS_OF = "2026-08-18";

const STATE_CODE: Record<string, string> = {
  alabama: "al", alaska: "ak", arizona: "az", arkansas: "ar", california: "ca",
  colorado: "co", connecticut: "ct", delaware: "de", florida: "fl", georgia: "ga",
  hawaii: "hi", idaho: "id", illinois: "il", indiana: "in", iowa: "ia", kansas: "ks",
  kentucky: "ky", louisiana: "la", maine: "me", maryland: "md", massachusetts: "ma",
  michigan: "mi", minnesota: "mn", mississippi: "ms", missouri: "mo", montana: "mt",
  nebraska: "ne", nevada: "nv", "new hampshire": "nh", "new jersey": "nj",
  "new mexico": "nm", "new york": "ny", "north carolina": "nc", "north dakota": "nd",
  ohio: "oh", oklahoma: "ok", oregon: "or", pennsylvania: "pa", "rhode island": "ri",
  "south carolina": "sc", "south dakota": "sd", tennessee: "tn", texas: "tx",
  utah: "ut", vermont: "vt", virginia: "va", washington: "wa", "west virginia": "wv",
  wisconsin: "wi", wyoming: "wy",
};

/** The two-letter code for a state named anywhere in a forum/jurisdiction string. */
export function stateCodeFromForum(forum: string): string | undefined {
  const text = forum.toLowerCase();
  const name = Object.keys(STATE_CODE)
    .sort((a, b) => b.length - a.length)
    .find((candidate) => text.includes(candidate));
  return name ? STATE_CODE[name] : undefined;
}

/**
 * Words that mark a matter as reaching state administrative rules, not merely
 * statutes. Deliberately narrow: "regulation" and "rule" alone are too common,
 * so the trigger requires the administrative sense a licensing or agency matter
 * carries.
 */
const ADMIN_SIGNAL =
  /\b(administrative rule|administrative code|admin(?:istrative)? procedure|contested case|agency rule|implementing rule|rulemaking|regulatory scheme|licen[cs]e (?:suspension|revocation|discipline)|professional discipline|permit condition)\b/i;

export type StateRegulationGap = {
  stateCode: string;
  disclosure: string;
};

/**
 * Does this matter need state regulations the corpus does not hold?
 *
 * Returns a disclosure only when BOTH hold: the question is administrative in
 * the sense above, and the forum's state is not in the loaded set. A matter
 * that only needs statutes gets nothing, because the statutes ARE loaded and
 * there is no gap to disclose.
 */
export function stateRegulationGap(forum: string | undefined, question: string): StateRegulationGap | null {
  if (!forum || !ADMIN_SIGNAL.test(question)) return null;
  const stateCode = stateCodeFromForum(forum);
  if (!stateCode || STATES_WITH_LOADED_REGULATIONS.includes(stateCode)) return null;
  return {
    stateCode,
    disclosure:
      `This matter turns on ${stateCode.toUpperCase()} state administrative rules, and this run's corpus holds ${stateCode.toUpperCase()} statutes but not ${stateCode.toUpperCase()} regulations. ` +
      "The regulatory analysis is therefore incomplete: the statutory framework is present, the implementing rules are not retrieved. " +
      "This is a gap in this system's coverage, not evidence that the rules do not exist. A lawyer must consult the state's own administrative code directly.",
  };
}
