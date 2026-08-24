// The "no citation no mention" gate. Runs OUTSIDE the model:
//  1. Closed universe — every cited sourceId must exist in the evidence set,
//     and every evidence source already comes from an allowlisted provider.
//  2. No citation, no mention — findings with zero citations are dropped.
//  3. Every citation STRING written into a finding must also name an authority
//     the search actually retrieved. Rules 3 to 5 below are one rule applied to
//     each family of citation format: US reporter cites, Canadian and UK neutral
//     citations, ECLIs, CELEX numbers, EU instruments, the US Code, the CFR, and
//     named UK Acts.
//
// THE INVARIANT, stated once because it was previously broken in three places:
// the retrieved evidence set is the ONLY way a citation passes. A repository
// confirming that an authority exists is NOT a way in. That distinction is the
// whole product — "the model never introduces authority" and "the authority the
// model introduces is real" are different promises, and only the first is the one
// being sold. Each family's resolver is therefore a DIAGNOSTIC: it runs after the
// decision to drop, to say whether the citation was invented or merely
// remembered, so the report can tell a lawyer which happened.

import type { DroppedFinding, Finding, LegalSource, Memo, Verification } from "./types";
import type { CitationFamily, ExtractedCitation } from "./cite-extract";
import { extractCitations } from "./cite-extract";
import { lookupCitationsInText } from "./providers/courtlistener";
import { resolveNeutralCitation } from "./providers/canlii";
import { resolveUkNeutralCitation } from "./providers/findcaselaw";
import { resolveCelex, resolveEcli } from "./providers/eurlex";
import { resolveEchrEcli } from "./providers/hudoc";
import { resolveCfrNode } from "./providers/ecfr";
// Resolved against the LOCAL corpus, not the commercial API. Same contract,
// same null-means-unavailable semantics — but free and offline, so it can run on
// every state citation a model emits rather than being rationed by credits.
import { resolveStateCitation } from "./providers/open-us-law";

const CA_NEUTRAL_RE = /\b(\d{4})\s+(SCC|FCA|FC|ONCA|ONSC|BCCA|BCSC|ABCA|ABQB|ABKB|SKCA|MBCA|NSCA|NBCA|QCCA|QCCS)\s+\d{1,4}\b/g;
// UK neutral citations, in the three shapes the numbering actually takes:
// division after the number (EWHC), division before it (EWCA), and none.
const UK_NEUTRAL_RE =
  /\[\d{4}\]\s+(?:(?:EWHC|UKUT|UKFTT|EWCOP)\s+\d{1,5}\s+\([A-Za-z]{1,8}\)|EWCA\s+(?:Civ|Crim)\s+\d{1,5}|(?:UKSC|UKPC|UKHL|EWFC|EWCC|UKIPTRIB)\s+\d{1,5})/g;
// European Case Law Identifiers: ECLI:EU:… for the CJEU, ECLI:CE:ECHR:… for
// Strasbourg. Each resolves against a different repository.
// The trailing segment may contain dots, but only between characters — writing
// it as [A-Z0-9.]+ swallows the full stop that ends the sentence, and
// "ECLI:EU:C:2015:650." resolves against nothing, which would drop a finding
// for citing a real judgment correctly.
const ECLI_RE = /\bECLI:[A-Z]{2}:[A-Z]{1,7}:\d{4}:[A-Z0-9]+(?:\.[A-Z0-9]+)*/gi;
const CELEX_RE = /\b[1-9]\d{4}[A-Z]{1,2}\d{4}(?:\(\d{2}\))?\b/g;
// US citation shapes worth sending to the lookup — cheap pre-filter so we only
// call CourtListener when a finding actually contains something citation-like.
const US_CITE_HINT_RE = /\b\d{1,4}\s+(U\.?\s?S\.?|S\.?\s?Ct\.?|F\.\s?(?:2d|3d|4th)|F\.?\s?Supp\.?(?:\s?2d|\s?3d)?|L\.?\s?Ed\.?)\s?\d/;
const US_REPORTER_IDENTITY_RE =
  /\b\d{1,4}\s+(?:U\.?\s?S\.?|S\.?\s?Ct\.?|F\.\s?(?:2d|3d|4th)|F\.?\s?Supp\.?(?:\s?2d|\s?3d)?|L\.?\s?Ed\.?|B\.?R\.?)\s+\d+\b/i;
const canonicalReporter = (value: string) => value.replace(/[.\s]+/g, "").toLowerCase();

// LEGISLATION. Case citations were checked from the start; statutory ones were
// not checked anywhere, in any jurisdiction, even though four of the seven
// non-Canadian repositories are statutory. A finding could read "under 11
// U.S.C. § 365(d)(4)" and nothing looked at the section number.
const USC_RE = /\b\d{1,2}\s+U\.?\s?S\.?\s?C\.?\s*(?:§+\s*)?\d[0-9A-Za-z\-]*(?:\([0-9A-Za-z]+\))*/g;
const CFR_RE = /\b\d{1,2}\s+C\.?\s?F\.?\s?R\.?\s*(?:§+\s*)?(?:pt\.?\s*)?\d[0-9A-Za-z.\-]*/g;
// STATE statutes and regulations. A DELIBERATELY NARROW FLOOR, not a general
// parser.
//
// There is no single state citation grammar. "Tex. Property Code § 92.052",
// "720 ILCS 5/12-1" and "Mass. Gen. Laws ch. 186, § 15B" are three different
// shapes and there are fifty states, so the model extractor carries this family
// and catches what this misses. What this pattern must never do is match
// something that is not a state citation: a false positive drops a finding the
// evidence supports, and deleting correct work is the worse failure.
//
// So it is anchored on an enumerated state abbreviation, and every ambiguous
// short form ("Or.", "La.", "Me.") requires its full stop, because a bare "Or"
// or "Me" occurs in ordinary prose. Missing a citation here costs nothing: the
// extractor sees it, and the evidence set is the gate either way.
const STATE_STATUTE_RE = new RegExp(
  [
    "\\b(?:",
    // Full state names that cannot be confused with an English word.
    "(?:Alaska|Idaho|Iowa|Ohio|Utah)",
    // Abbreviations, full stop required.
    "|(?:Ala|Ariz|Ark|Cal|Colo|Conn|Del|Fla|Ga|Haw|Ill|Ind|Kan|Ky|La|Me|Md|Mass|Mich|Minn|Miss|Mo|Mont|Neb|Nev|Okla|Or|Pa|Tenn|Tex|Vt|Va|Wash|Wis|Wyo)\\.",
    // Two-letter states written with stops: N.Y., S.C., R.I., W. Va., D.C.
    "|(?:N\\.\\s?(?:H|J|M|Y|C|D)|S\\.\\s?(?:C|D)|R\\.\\s?I|W\\.\\s?Va|D\\.\\s?C)\\.",
    ")",
    // The code's name, then a section symbol and a number. Letters and light
    // punctuation only between the two: a comma or a digit here means we have
    // wandered out of the code name and into something else.
    //
    // THE SECTION NUMBER MUST NOT END ON A DOT, and this is not a nicety. Written
    // as [0-9A-Za-z.-]* it swallows the full stop that ends the sentence, so
    // "under Wis. Stat. § 704.07." is captured with the period attached, sent to
    // the resolver in that form, and comes back unresolved — reporting a REAL
    // Wisconsin provision as fabricated. Caught in testing, and it is the same
    // defect ECLI_RE above already carries a warning about. Dots are therefore
    // allowed only BETWEEN characters, never trailing.
    "\\s+[A-Z][A-Za-z.'&\\s]{1,40}?§+\\s*\\d[0-9A-Za-z\\-]*(?:\\.[0-9A-Za-z\\-]+)*(?:\\([0-9A-Za-z]+\\))*",
    // Illinois puts the chapter first and uses no section symbol at all.
    "|\\b\\d{1,4}\\s+ILCS\\s+\\d+\\/\\d[0-9A-Za-z\\-]*(?:\\.[0-9A-Za-z\\-]+)*",
  ].join(""),
  "g",
);
// "Insolvency Act 1986", "Companies Act 2006" — the UK's citable unit is the
// Act's name and year, and legislation.gov.uk has no lookup keyed on that alone.
//
// The optional pinpoint tail is load-bearing, not decoration. Without it the
// pattern stopped at the year, so "the Insolvency Act 1986, s. 300" was compared
// as bare "Insolvency Act 1986" — which matched evidence holding s. 178, and a
// statement about a section the search never fetched passed verification. The
// Act being in the universe does not put every one of its sections there.
const UK_ACT_RE =
  /\b(?:[A-Z][A-Za-z’'()\-]*\s+){1,6}Act\s+\d{4}(?:,?\s+(?:sections?|schedules?|sch|ss?)\.?\s*\d[0-9A-Za-z.()\-]*)?/g;
// "Regulation (EU) 2015/848" · "Directive 2001/23/EC" — the designation IS the
// citation, and it maps onto a CELEX number deterministically.
const EU_INSTRUMENT_RE =
  /\b(?:Regulation|Directive|Decision)\s*(?:\((?:EU|EC|EEC|Euratom)\)\s*)?(?:No\.?\s*)?\d{1,4}\/\d{2,4}/gi;

/**
 * A section reference, which is what makes a trailing bracket a pinpoint rather
 * than part of the authority's name.
 */
const SECTION_MARKER = /(?:§|\bss?\.?\s|\bart\.?\s|\breg\.?\s|\bpara\.?\s|\bsch\.?\s|\br\.?\s)/i;

/**
 * Subsection brackets at the very END of a citation: "(d)(4)", "(1)", "(a)".
 * Short and alphanumeric — long bracketed text is a court and a year, not a
 * subsection.
 */
const SUBSECTION_TAIL = /(?:\([0-9A-Za-z]{1,4}\))+$/;

/**
 * A citation reduced to the form two spellings of the same authority share.
 *
 * The subsection strip is the load-bearing part: evidence carries the section
 * ("11 U.S.C. § 365") while a finding cites the paragraph it actually relies on
 * ("11 U.S.C. § 365(d)(4)"). Those are the same provision, and a comparison
 * that called them different would delete correct work.
 *
 * IT MUST STRIP ALMOST NOTHING ELSE. This function used to cut from the first
 * "(" to the end of the string, which is fine for "§ 365(d)(4)" and catastrophic
 * for EU law, where the bracket arrives third word in: "Regulation (EU)
 * 2016/679" reduced to the single word "regulation", so every EU instrument —
 * including one the model invented — compared equal to every other. A fabricated
 * "Regulation (EU) 9999/999" passed verification whenever any real EU regulation
 * sat in the evidence. Reproduced live before this was changed.
 *
 * So the strip is now anchored to the end AND conditional on the citation
 * actually containing a section reference. Two consequences worth knowing:
 *   - "[2011] EWHC 3422 (Ch)" keeps its division. It is part of the citation:
 *     (Ch) and (Comm) are different courts, and collapsing them would trade the
 *     EU collision for a UK one.
 *   - A pinpoint clause outside brackets ("…, art. 13") is NOT stripped. That is
 *     deliberate: stripping it would make s. 178 and s. 300 of the same Act
 *     compare equal, and a model citing a section the search never returned
 *     would pass. Narrowing below the section we retrieved is fine; wandering to
 *     a different section is not.
 */
function normaliseCite(raw: string): string {
  const flat = raw
    .replace(/\s+/g, " ")
    .trim()
    // A leading definite article. Legal prose opens sentences with "The
    // Insolvency Act 1986 permits…", and UK_ACT_RE captures the article along
    // with the name, so the needle became "The Insolvency Act 1986" and never
    // matched evidence titled "Insolvency Act 1986" — deleting a finding that
    // correctly cited an Act we had retrieved. No citation format in this engine
    // legitimately begins with "the", so stripping it is safe for every family.
    .replace(/^the\s+/i, "")
    // Abbreviation punctuation. "11 USC § 365" and "11 U.S.C. § 365" are the
    // same provision spelled two ways, and the model writes whichever it likes.
    // Dropping the dots from letter-dot runs makes them converge. Applied to both
    // sides of every comparison, so it can never merge two different authorities
    // — only two spellings of one.
    .replace(/([A-Za-z])\.(?=[A-Za-z]\.|\s|$)/g, "$1")
    // Section words. A provider writes "s. 178"; a model writes "section 178".
    // Same provision, so they have to converge before comparison — otherwise
    // capturing the pinpoint (above) would turn every correctly-cited section
    // into a false-positive drop.
    .replace(/\b(?:sections?|ss)\b\.?/gi, "s")
    .replace(/\b(?:schedules?)\b\.?/gi, "sch");
  const body = SECTION_MARKER.test(flat) ? flat.replace(SUBSECTION_TAIL, "") : flat;
  return body
    .replace(/[.,;:]+$/, "")
    .trim()
    .toLowerCase();
}

/** Substring, but only on a citation boundary — "§ 365" must not match "§ 3651". */
function containsCitation(haystack: string, needle: string): boolean {
  const at = haystack.indexOf(needle);
  if (at === -1) return false;
  const before = haystack.charAt(at - 1);
  const after = haystack.charAt(at + needle.length);
  return !/[0-9a-z]/.test(before) && !/[0-9a-z]/.test(after);
}

/**
 * Is this authority already in the retrieved evidence?
 *
 * This is the check that matters most, because the closed-universe rule means
 * a legitimate citation should ALWAYS correspond to a source the engine
 * retrieved. A resolver is the second chance, not the first.
 */
function inEvidence(cite: string, evidence: LegalSource[]): boolean {
  const wanted = normaliseCite(cite);
  if (!wanted) return false;
  return evidence.some(
    (s) => s.citation && containsCitation(normaliseCite(s.citation), wanted),
  );
}

/**
 * "24 C.F.R. § 203.500" → title 24, section 203.500.
 * "12 C.F.R. pt. 1026"  → title 12, PART 1026.
 *
 * Which one it is has to be decided here, because eCFR 404s a part looked up as
 * a section. Two signals, either sufficient: an explicit "pt.", or the absence
 * of a dot — CFR section numbers always carry one ("1026.1"), part numbers never
 * do ("1026").
 */
function resolveCfrCitation(cite: string): Promise<boolean | null> {
  const m = /^(\d{1,2})\s+C\.?\s?F\.?\s?R\.?\s*(?:§+\s*)?(pt\.?\s*)?(\d[0-9A-Za-z.\-]*)/i.exec(
    cite.trim(),
  );
  if (!m) return Promise.resolve(null);
  const value = m[3].replace(/[.,;:]+$/, "");
  const isPart = Boolean(m[2]) || !value.includes(".");
  return resolveCfrNode(m[1], { kind: isPart ? "part" : "section", value });
}

/**
 * "Regulation (EU) 2015/848" → CELEX 32015R0848, then resolved against EUR-Lex.
 *
 * Sector 3 is legislation; R, L and D are regulation, directive and decision.
 * The two numbers swap order by era — modern instruments are year/number, older
 * ones number/year — so whichever half looks like a year IS the year.
 */
function resolveEuInstrument(cite: string): Promise<boolean | null> {
  const m = /^(Regulation|Directive|Decision)\s*(?:\((?:EU|EC|EEC|Euratom)\)\s*)?(?:No\.?\s*)?(\d{1,4})\/(\d{2,4})/i.exec(
    cite.trim(),
  );
  if (!m) return Promise.resolve(null);
  const kind = { regulation: "R", directive: "L", decision: "D" }[m[1].toLowerCase()];
  const isYear = (v: string) => /^(?:19|20)\d{2}$/.test(v);
  const year = isYear(m[2]) ? m[2] : isYear(m[3]) ? m[3] : null;
  const num = year === m[2] ? m[3] : m[2];
  if (!kind || !year || !num) return Promise.resolve(null);
  return resolveCelex(`3${year}${kind}${num.padStart(4, "0")}`);
}

// Prose in the memo must contain NO citation strings — the footnotes are
// generated from the evidence records, so anything the model typed itself is
// unchecked by construction. This catches the rule-7 violation directly.
const PROSE_CITE_RE = new RegExp(
  [
    US_CITE_HINT_RE.source,
    CA_NEUTRAL_RE.source,
    UK_NEUTRAL_RE.source,
    ECLI_RE.source,
    String.raw`\b\d{1,2}\s+U\.?\s?S\.?C\.?\s*§`, // 11 U.S.C. §
    CFR_RE.source, // 29 C.F.R. § 1910.1200
    STATE_STATUTE_RE.source, // Tex. Property Code § 92.052 · 720 ILCS 5/12-1
    UK_ACT_RE.source, // Insolvency Act 1986
    String.raw`\bR\.?S\.?C\.?\s*\d{4}`, // R.S.C. 1985
    String.raw`\b\d{1,3}\s+B\.?R\.?\s+\d`, // 269 B.R. 12
    String.raw`\bCase\s+[CTF]-\d+\/\d+`, // Case C-126/16
    // Regulation (EU) 2015/848 · Directive 2001/23/EC — the formal designation
    // IS the citation, so it belongs in a footnote, not in the prose.
    String.raw`\b(?:Regulation|Directive|Decision)\s*(?:\((?:EU|EC|EEC|Euratom)\)\s*)?(?:No\s*)?\d{1,4}\/\d{2,4}(?:\/(?:EU|EC|EEC|Euratom))?`,
  ].join("|"),
  "i",
);

const TREATMENT_STEMS = [
  "overrul(?:e|ed|es|ing)", "abrogat(?:e|ed|es|ing)",
  "supersed(?:e|ed|es|ing)", "vacat(?:e|ed|es|ing)",
  "revers(?:e|ed|es|ing)", "distinguish(?:ed|es|ing)?",
  "declin(?:e|ed|es|ing) to follow", "follow(?:ed|s|ing)?", "limit(?:ed|s|ing)?",
];
// Every treatment verb is polysemous in legal prose: courts overrule objections,
// opinions distinguish concepts, burdens reverse, and analysis may be followed
// by a conclusion. Classification therefore requires both a judicial actor and
// an identifiable treated authority; proximity to the word "court" is not enough.
const TREATING_ACTOR = "(?:we|court|courts|case|cases|panel|panels|decision|decisions|opinion|opinions|authority|precedent)";
const GENERIC_TREATED_AUTHORITY =
  "(?:(?:(?:the|this|that|an?)\\s+)?(?:(?:earlier|later|cited|controlling|binding|persuasive)\\s+)?(?:authority|precedent)|" +
  "(?:(?:the\\s+)?(?:earlier|later|cited|controlling|binding|persuasive)|this|that)\\s+(?:case|decision|opinion))";
const CASE_NAME_AT_START_RE = /^[A-Z][A-Za-z'’-]{2,}(?:\s+v\.?\s+[A-Z][A-Za-z'’.-]{2,})?\b/;
const CASE_NAME_RE = /\b[A-Z][A-Za-z'’-]{2,}(?:\s+v\.?\s+[A-Z][A-Za-z'’.-]{2,})?\b/g;
const TREATMENT_AUXILIARIES = "(?:(?:has|have|had|is|are|was|were|be|been|being)\\s+){0,2}";
const TREATMENT_ADVERBS = "(?:(?:[a-z]+ly|now)\\s+){0,2}";

function treatmentClaimStems(text: string): string[] {
  return TREATMENT_STEMS.filter((stem) => {
    const active = new RegExp(
      `${TREATING_ACTOR}\\s+${TREATMENT_AUXILIARIES}${TREATMENT_ADVERBS}(?:${stem})(?![a-z])\\s+`,
      "ig",
    );
    for (const match of text.matchAll(active)) {
      const target = text.slice((match.index ?? 0) + match[0].length);
      if (new RegExp(`^${GENERIC_TREATED_AUTHORITY}\\b`, "i").test(target) || CASE_NAME_AT_START_RE.test(target)) return true;
    }
    const passiveGeneric = new RegExp(
      `${GENERIC_TREATED_AUTHORITY}.{0,30}(?:has|have|had|is|are|was|were|be|been|being)\\s+${TREATMENT_ADVERBS}(?:${stem})(?![a-z])(?:\\s+(?:by|in)\\s+(?:(?:the|a)\\s+)?(?:(?:later|subsequent)\\s+)?${TREATING_ACTOR})?`,
      "i",
    );
    if (passiveGeneric.test(text)) return true;
    for (const name of text.matchAll(CASE_NAME_RE)) {
      const afterName = text.slice((name.index ?? 0) + name[0].length);
      if (new RegExp(
        `^\\s+(?:has|have|had|is|are|was|were|be|been|being)\\s+${TREATMENT_ADVERBS}(?:${stem})(?![a-z])(?:\\s+(?:by|in)\\s+(?:(?:the|a)\\s+)?(?:(?:later|subsequent)\\s+)?${TREATING_ACTOR})?`,
        "i",
      ).test(afterName)) return true;
    }
    return false;
  });
}

function concreteTreatmentTargets(text: string, stem: string): string[] {
  const targets: string[] = [];
  const active = new RegExp(
    `${TREATING_ACTOR}\\s+${TREATMENT_AUXILIARIES}${TREATMENT_ADVERBS}(?:${stem})(?![a-z])\\s+`,
    "ig",
  );
  for (const match of text.matchAll(active)) {
    const target = text.slice((match.index ?? 0) + match[0].length).match(CASE_NAME_AT_START_RE)?.[0];
    if (target) targets.push(target);
  }
  for (const name of text.matchAll(CASE_NAME_RE)) {
    const afterName = text.slice((name.index ?? 0) + name[0].length);
    if (new RegExp(
      `^\\s+(?:has|have|had|is|are|was|were|be|been|being)\\s+${TREATMENT_ADVERBS}(?:${stem})(?![a-z])`,
      "i",
    ).test(afterName)) targets.push(name[0]);
  }
  return [...new Set(targets)];
}

function sourceNamesTarget(sourceText: string, target: string): boolean {
  const escaped = target.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`\\b${escaped}\\b`, "i").test(sourceText);
}

function sourceExpresslySupportsTreatment(context: string, stem: string): boolean {
  if (treatmentClaimStems(context).includes(stem)) return true;
  if (new RegExp(
    `${TREATING_ACTOR}\\s+did\\s+not\\s+(?:hesitate|fail)\\s+to\\s+(?:${stem})(?![a-z])\\s+`,
    "i",
  ).test(context)) return true;
  for (const name of context.matchAll(CASE_NAME_RE)) {
    const afterName = context.slice((name.index ?? 0) + name[0].length);
    if (new RegExp(
      `^\\s+(?:has|have|had|is|are|was|were|be|been|being)\\s+${TREATMENT_ADVERBS}(?:${stem})(?![a-z])(?:\\s*[.;,:]|$)`,
      "i",
    ).test(afterName)) return true;
  }
  return false;
}

/** Fail closed on citator-like claims unless a cited opinion expressly uses the treatment verb. */
export function treatmentClaimSupported(
  text: string,
  sourceIds: readonly string[],
  evidence: readonly LegalSource[],
): boolean {
  const claimedStems = treatmentClaimStems(text);
  if (claimedStems.length === 0) return true;
  const cited = new Set(sourceIds);
  return claimedStems.every((claimedStem) => {
    const concreteTargets = concreteTreatmentTargets(text, claimedStem);
    return evidence.some((source) => {
    if (!cited.has(source.id) || source.type !== "case") return false;
    const verb = new RegExp(`(?:${claimedStem})(?![a-z])`, "ig");
    for (const match of source.excerpt.matchAll(verb)) {
      const start = match.index ?? 0;
      const before = source.excerpt.slice(Math.max(0, start - 180), start);
      const after = source.excerpt.slice(start, start + 180);
      const negation = claimedStem.startsWith("declin")
        ? /\b(?:not|never|no longer|refus\w*|cannot|can't|couldn't|didn't|doesn't|don't|hasn't|haven't|hadn't|isn't|aren't|wasn't|weren't|won't|wouldn't|shouldn't)\b/i
        : /\b(?:not|never|no longer|declin\w*|refus\w*|cannot|can't|couldn't|didn't|doesn't|don't|hasn't|haven't|hadn't|isn't|aren't|wasn't|weren't|won't|wouldn't|shouldn't)\b/i;
      const affirmativeDespiteNot = new RegExp(
        `did\\s+not\\s+(?:hesitate|fail)\\s+to\\s+(?:${claimedStem})(?![a-z])`,
        "i",
      ).test(`${before}${after}`);
      if (negation.test(before) && !affirmativeDespiteNot) {
        continue;
      }
      const context = `${before}${after}`;
      if (concreteTargets.some((target) => !sourceNamesTarget(context, target))) continue;
      if (sourceExpresslySupportsTreatment(context, claimedStem)) {
        return true;
      }
    }
    return false;
    });
  });
}

/**
 * The memo is verified with the same closed-universe rule as findings.
 * Citation-string lookups are unnecessary here and deliberately skipped: the
 * model is forbidden from writing citation strings into memo prose, so a
 * proposition containing one is dropped outright rather than checked.
 */
export function verifyMemo(
  memo: Memo | undefined,
  evidence: LegalSource[],
): { memo?: Memo; dropped: DroppedFinding[] } {
  if (!memo) return { dropped: [] };
  const evidenceIds = new Set(evidence.map((s) => s.id));
  const dropped: DroppedFinding[] = [];

  const paragraphs = memo.paragraphs
    .map((para) =>
      para.filter((prop) => {
        const text = prop.text.trim();
        if (!text) return false;

        if (prop.sourceIds.length === 0) {
          dropped.push({ text, reason: "Memo passage with no citation — dropped, not softened." });
          return false;
        }
        const unknown = prop.sourceIds.filter((id) => !evidenceIds.has(id));
        if (unknown.length > 0) {
          dropped.push({
            text,
            reason: `Memo passage cites sources outside the retrieved evidence set (${unknown.join(", ")}).`,
          });
          return false;
        }
        if (PROSE_CITE_RE.test(text)) {
          dropped.push({
            text,
            reason: "Memo passage wrote its own citation string — dropped; footnotes are generated, not typed.",
          });
          return false;
        }
        if (!treatmentClaimSupported(text, prop.sourceIds, evidence)) {
          dropped.push({
            text,
            reason: "Case-treatment claim is not stated in the cited opinion text — dropped.",
          });
          return false;
        }
        return true;
      }),
    )
    .filter((para) => para.length > 0);

  if (paragraphs.length === 0) return { dropped };
  return { memo: { title: memo.title, paragraphs }, dropped };
}

/** ECLI is one format over two archives: Strasbourg's, and everything else. */
function resolveEuropeanEcli(ecli: string): Promise<boolean | null> {
  return /^ECLI:CE:ECHR:/i.test(ecli) ? resolveEchrEcli(ecli) : resolveEcli(ecli);
}

/** Which repository and resolver each extracted family answers to. */
const FAMILY_REPOSITORY: Record<
  CitationFamily,
  { repository: string; resolve: ((cite: string) => Promise<boolean | null>) | null }
> = {
  "us-reporter": { repository: "CourtListener", resolve: null },
  "us-code": { repository: "the US Code", resolve: null },
  // Vaquill's resolver answers "does this provision exist" for state law, which
  // nothing in this engine could do before. Diagnostic only, like every other
  // entry here: it explains a drop, it never causes a citation to be kept.
  "us-state": { repository: "the state codes", resolve: resolveStateCitation },
  cfr: { repository: "the eCFR", resolve: resolveCfrCitation },
  "uk-neutral": { repository: "Find Case Law", resolve: resolveUkNeutralCitation },
  "uk-act": { repository: "UK legislation", resolve: null },
  ecli: { repository: "the European archives", resolve: resolveEuropeanEcli },
  celex: { repository: "EUR-Lex", resolve: resolveCelex },
  "eu-instrument": { repository: "EUR-Lex", resolve: resolveEuInstrument },
  "ca-neutral": { repository: "CanLII", resolve: resolveNeutralCitation },
  other: { repository: "the connected repositories", resolve: null },
};

/**
 * Is an extracted citation covered by the retrieved evidence?
 *
 * The model has already done the hard part — separating the authority's identity
 * from the pinpoint — so this is a comparison rather than a parse. Two ways to be
 * covered, and the second is why the extractor is worth having:
 *
 *   · the citation as written appears in an evidence record, or
 *   · the INSTRUMENT appears in an evidence record. Citing a subsection of a
 *     provision we retrieved in full is legitimate; the text is in hand.
 *
 * What is deliberately NOT enough: naming an instrument we hold and then pointing
 * at a different section of it. "Insolvency Act 1986, s. 300" against evidence
 * holding s. 178 is an assertion about text this engine never fetched, so the
 * pinpoint has to agree when the evidence itself carries one.
 */
function extractedInEvidence(cite: ExtractedCitation, evidence: LegalSource[]): boolean {
  if (inEvidence(cite.raw, evidence)) return true;

  const instrument = normaliseCite(cite.instrument);
  if (!instrument) return false;

  return evidence.some((source) => {
    const stored = normaliseCite(source.citation ?? "");
    const storedTitle = normaliseCite(source.title ?? "");
    const storedCaseIdentity = normaliseCite(
      [source.title, source.citation].filter(Boolean).join(", "),
    );
    const extractedReporter =
      cite.family === "us-reporter"
        ? canonicalReporter(US_REPORTER_IDENTITY_RE.exec(cite.instrument)?.[0] ?? "")
        : "";
    const storedReporter =
      cite.family === "us-reporter"
        ? canonicalReporter(US_REPORTER_IDENTITY_RE.exec(source.citation ?? "")?.[0] ?? "")
        : "";
    if (!stored && !storedTitle) return false;
    const sameAuthority =
      (stored !== "" && containsCitation(stored, instrument)) ||
      (storedCaseIdentity !== "" &&
        (containsCitation(storedCaseIdentity, instrument) ||
          containsCitation(instrument, storedCaseIdentity))) ||
      (storedTitle !== "" &&
        (containsCitation(storedTitle, instrument) || containsCitation(instrument, storedTitle))) ||
      // Citation extractors reasonably return either the reporter cite alone
      // ("269 B.R. 12") or the case name plus reporter cite
      // ("In re Crown Books Corp., 269 B.R. 12"). A retrieved reporter citation
      // embedded on a citation boundary in the longer extracted identity is the
      // same US authority, not a different remembered case.
      (cite.family === "us-reporter" &&
        stored !== "" &&
        (containsCitation(instrument, stored) ||
          (extractedReporter !== "" && extractedReporter === storedReporter)));
    if (!sameAuthority) return false;
    // A reporter abbreviation ending in "R." (for example "269 B.R. 12")
    // is not a rule pinpoint. Applying the generic r. 12 parser here turns the
    // reporter's first page into a missing pinpoint and deletes the right case.
    if (cite.family === "us-reporter") return true;
    // The evidence record carries a pinpoint of its own. Accept only the same
    // one, or a narrower reference inside it.
    const storedPin = pinpointOf(source.citation ?? "");
    if (!storedPin) return true;
    const citedPin = normaliseCite(cite.pinpoint ?? "");
    return citedPin === "" ? false : citedPin.startsWith(storedPin) || storedPin.startsWith(citedPin);
  });
}

/** The pinpoint an evidence citation already carries, normalised, or "". */
function pinpointOf(citation: string): string {
  const m = /,?\s*((?:s|ss|sch|art|reg|r|para)\b\.?\s*\d[0-9A-Za-z.()\-]*)\s*$/i.exec(citation.trim());
  return m ? normaliseCite(m[1]) : "";
}

/**
 * The model's extractions, checked against the same gate as the patterns'.
 *
 * Returns a drop reason for the first citation the evidence does not cover, or
 * null. Additive by construction: the caller has already run its pattern floor,
 * so anything found here is a citation the patterns missed.
 */
async function checkExtracted(
  cites: ExtractedCitation[],
  evidence: LegalSource[],
): Promise<string | null> {
  for (const cite of cites) {
    if (extractedInEvidence(cite, evidence)) continue;
    const { repository, resolve } = FAMILY_REPOSITORY[cite.family];
    return unretrievedReason(cite.raw, resolve, repository);
  }
  return null;
}

/**
 * Why a citation the engine never retrieved was dropped.
 *
 * The drop is decided before this is called — being real is not a reason to keep
 * a citation. The resolver runs only to say WHICH kind of failure it was, because
 * "the model invented a case" and "the model remembered a real case we never
 * looked at" are very different problems and the report should not blur them.
 */
async function unretrievedReason(
  cite: string,
  resolve: ((cite: string) => Promise<boolean | null>) | null,
  repository: string,
): Promise<string> {
  const resolved = resolve ? await resolve(cite) : null;
  if (resolved === false) {
    return `Citation "${cite}" does not exist in ${repository} — dropped as fabricated.`;
  }
  if (resolved === true) {
    return (
      `Citation "${cite}" is a real authority in ${repository}, but this search never ` +
      `retrieved it — dropped, because a citation the repositories did not return is one ` +
      `the model supplied from memory.`
    );
  }
  return `Citation "${cite}" is not among the retrieved authorities (${repository}) — dropped as unverified.`;
}

/**
 * One family of citation strings, checked against the retrieved evidence.
 *
 * THE EVIDENCE SET IS THE ONLY WAY TO PASS. This function used to keep a
 * citation absent from the evidence whenever its repository confirmed the
 * authority exists — which quietly inverted the product's central claim from
 * "the model never introduces authority" to "the authority it introduces is
 * real". Those are not the same promise, and only the first one is the one being
 * sold. Reproduced live before this was changed: a finding citing Regulation
 * (EU) 2015/848 survived on evidence that contained only the GDPR.
 *
 * A resolver is now a diagnostic, never an admission path.
 */
async function checkCitationFamily(
  text: string,
  evidence: LegalSource[],
  pattern: RegExp,
  resolve: ((cite: string) => Promise<boolean | null>) | null,
  repository: string,
): Promise<string | null> {
  for (const raw of text.match(pattern) ?? []) {
    const cite = raw.replace(/\s+/g, " ").trim();
    if (inEvidence(cite, evidence)) continue;
    return unretrievedReason(cite, resolve, repository);
  }
  return null;
}

export async function verifyFindings(
  rawFindings: Finding[],
  evidence: LegalSource[],
): Promise<{ findings: Finding[]; verification: Verification }> {
  const evidenceIds = new Set(evidence.map((s) => s.id));
  const kept: Finding[] = [];
  const dropped: DroppedFinding[] = [];
  let usChecked = 0;
  const usUnmatched: string[] = [];

  // The model-assisted scan, once for the whole batch. It ADDS to the pattern
  // families below; it never replaces them, so a failure here costs recall on the
  // long tail of citation spellings and costs nothing on the guarantee itself.
  // `citationScan` reports which scan actually ran, because a check that quietly
  // does less than it did yesterday is the kind of thing this product should say
  // out loud rather than hide.
  const extraction = await extractCitations(
    rawFindings.map((f, i) => ({ id: `f${i}`, text: (f.text ?? "").trim() })),
  );

  for (const [index, f] of rawFindings.entries()) {
    const text = (f.text ?? "").trim();
    if (!text) continue;

    // Rule 2 — no citation, no mention.
    if (!Array.isArray(f.sourceIds) || f.sourceIds.length === 0) {
      dropped.push({ text, reason: "No citation — dropped, not softened." });
      continue;
    }

    // Rule 1 — closed universe.
    const unknown = f.sourceIds.filter((id) => !evidenceIds.has(id));
    if (unknown.length > 0) {
      dropped.push({
        text,
        reason: `Cites sources outside the retrieved evidence set (${unknown.join(", ")}).`,
      });
      continue;
    }

    if (!treatmentClaimSupported(text, f.sourceIds, evidence)) {
      dropped.push({
        text,
        reason: "Case-treatment claim is not stated in the cited opinion text — dropped.",
      });
      continue;
    }

    // Rule 3 — US reporter citations. Same invariant as every other family: the
    // evidence set decides, and CourtListener only characterises the failure.
    //
    // This used to keep any citation CourtListener recognised, which meant a real
    // US case the search never returned sailed through — the largest jurisdiction
    // carrying the widest version of the hole fixed in checkCitationFamily.
    let usFailed: string | null = null;
    if (US_CITE_HINT_RE.test(text)) {
      try {
        const checks = await lookupCitationsInText(text);
        usChecked += checks.length;
        for (const check of checks) {
          const cite = (check.citation || "").trim();
          if (!cite) continue;
          if (inEvidence(cite, evidence)) continue;
          if (!check.matched) usUnmatched.push(cite);
          usFailed = check.matched
            ? `Citation "${cite}" is a real US authority, but this search never retrieved it — ` +
              `dropped, because a citation the repositories did not return is one the model ` +
              `supplied from memory.`
            : `Citation "${cite}" does not exist in CourtListener — dropped as fabricated.`;
          break;
        }
      } catch {
        // Lookup unavailable (rate limit / network). Fail closed: without the
        // lookup we cannot even characterise the citation, and the evidence set
        // is still the gate, so anything it does not carry is dropped.
        const covered = US_CITE_HINT_RE.test(text)
          ? (text.match(/\b\d{1,4}\s+[A-Za-z.\s]{2,12}\s?\d{1,5}\b/g) ?? []).every((c) =>
              inEvidence(c, evidence),
            )
          : true;
        if (!covered) {
          dropped.push({
            text,
            reason:
              "A US citation in this finding is not among the retrieved authorities, and " +
              "CourtListener was unavailable to check it — dropped.",
          });
          continue;
        }
      }
    }
    if (usFailed) {
      dropped.push({ text, reason: usFailed });
      continue;
    }

    // Rule 4 — Canadian neutral citations. Folded onto the same invariant; it
    // carried its own copy of the resolver-admits bug, and three implementations
    // of one rule is how the rule came to be broken in three places.
    const caFailed = await checkCitationFamily(
      text,
      evidence,
      CA_NEUTRAL_RE,
      resolveNeutralCitation,
      "CanLII",
    );
    if (caFailed) {
      dropped.push({ text, reason: caFailed });
      continue;
    }

    // Rule 5 — UK and European citations resolve against their own archives.
    const families: [RegExp, ((cite: string) => Promise<boolean | null>) | null, string][] = [
      [UK_NEUTRAL_RE, resolveUkNeutralCitation, "Find Case Law"],
      [ECLI_RE, resolveEuropeanEcli, "the European archives"],
      [CELEX_RE, resolveCelex, "EUR-Lex"],
      [EU_INSTRUMENT_RE, resolveEuInstrument, "EUR-Lex"],
      [CFR_RE, resolveCfrCitation, "the eCFR"],
      // State law. Until Vaquill there was no repository to ask, so a fabricated
      // "Tex. Property Code § 99999.999" could only ever be reported as
      // unverified. It is now reported as fabricated, which is a different
      // sentence to put in front of a lawyer.
      [STATE_STATUTE_RE, resolveStateCitation, "the state codes"],
      // No resolver: govinfo has no lookup keyed on title + section, and
      // legislation.gov.uk none keyed on an Act's name and year. Evidence-only.
      [USC_RE, null, "US Code"],
      [UK_ACT_RE, null, "UK legislation"],
    ];
    let euroFailed: string | null = null;
    for (const [pattern, resolve, repository] of families) {
      euroFailed = await checkCitationFamily(text, evidence, pattern, resolve, repository);
      if (euroFailed) break;
    }
    if (euroFailed) {
      dropped.push({ text, reason: euroFailed });
      continue;
    }

    // Rule 6 — anything the patterns did not see. Runs last because it is the
    // widest net, and a finding that failed a pattern family has already been
    // dropped with a more specific reason.
    const extractedFailed = await checkExtracted(
      extraction.byId.get(`f${index}`) ?? [],
      evidence,
    );
    if (extractedFailed) {
      dropped.push({ text, reason: extractedFailed });
      continue;
    }

    kept.push({
      text,
      sourceIds: f.sourceIds,
      adverse: Boolean(f.adverse),
      issueId: f.issueId,
      propositionKind: f.propositionKind,
    });
  }

  return {
    findings: kept,
    verification: {
      kept: kept.length,
      dropped,
      usCitationsChecked: usChecked,
      usCitationsUnmatched: usUnmatched,
      citationScan: extraction.ran ? "patterns+model" : "patterns-only",
      citationScanDetail: extraction.ran ? undefined : extraction.detail,
    },
  };
}
