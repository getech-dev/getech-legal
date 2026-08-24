import { activeProvider, apiCredential, callModel, modelFor } from "./model";

// Citation extraction, done by a model instead of by pattern matching.
//
// WHY THIS EXISTS. The verifier used to find citations with hand-tuned regular
// expressions, and in a single review that approach produced five defects in one
// file: a bracket strip that collapsed every EU regulation to the word
// "regulation" so fabricated citations passed; an Act pattern that swallowed a
// leading "The" and deleted correct findings; a pattern that stopped at the year
// so a claim about s. 300 matched evidence for s. 178; "11 USC" failing to meet
// "11 U.S.C."; and a CFR part validated as a section. Each fix was another
// pattern, and each new pattern was another edge case waiting. Ife's call, and
// it is the right one: a small model with a schema handles the long tail of how
// lawyers actually write citations far better than a regex ever will.
//
// THE ONE RULE THAT SURVIVES FROM THE OLD DESIGN, AND MUST. The model may only
// ADD detections. It never removes one, and it never decides anything.
//
//   · the caller unions these results with its own pattern matches, so a
//     citation either side spots is checked;
//   · when this is unavailable — no credential, rate limit, bad JSON, timeout —
//     the caller silently keeps its pattern floor and carries on;
//   · whether a citation is ACCEPTED is still decided in verify.ts against the
//     retrieved evidence set. This module answers "what citations are in this
//     text and what are their parts", never "is this citation allowed".
//
// That split is deliberate. A verification gate whose recall depends on a model
// call is a gate that fails open the moment the API is down, and in this product
// failing open means an unchecked citation reaching a lawyer. Model for recall,
// code for the decision.

/** Which repository and resolver a citation belongs to. */
export type CitationFamily =
  | "us-reporter"
  | "us-code"
  /**
   * A STATE statute, code or regulation. Separate from `us-code` because it
   * answers to a different repository: Vaquill resolves state citations, and
   * govinfo has never held a line of state law.
   *
   * This family leans harder on the model than any other. There is no single
   * state citation format: "Tex. Property Code § 92.052", "Wis. Stat. § 704.07",
   * "720 ILCS 5/12-1" and "Mass. Gen. Laws ch. 186, § 15B" are four different
   * grammars, and there are fifty states. A pattern that covered them all is
   * exactly the kind of thing the header of this file exists to warn about.
   */
  | "us-state"
  | "cfr"
  | "uk-neutral"
  | "uk-act"
  | "ecli"
  | "celex"
  | "eu-instrument"
  | "ca-neutral"
  | "other";

export type ExtractedCitation = {
  /** Verbatim, exactly as it appears in the text. */
  raw: string;
  family: CitationFamily;
  /**
   * The authority's identity with any pinpoint removed — "11 U.S.C. § 365",
   * "Insolvency Act 1986", "Regulation (EU) 2016/679". This is the field that
   * replaces the old bracket-stripping: the model separates identity from
   * pinpoint, so nothing has to guess where a citation ends.
   */
  instrument: string;
  /** The section, article, rule or subsection cited, if any. */
  pinpoint: string | null;
};

/** Extraction outcome, so the caller can report which scan actually ran. */
export type ExtractionResult = {
  /** Keyed by the id the caller supplied. Empty when the scan did not run. */
  byId: Map<string, ExtractedCitation[]>;
  ran: boolean;
  /** Why it did not run, for the run report. Absent on success. */
  detail?: string;
};

const MODEL = modelFor("citation");
/** Extraction is a small, bounded job — a large budget only buys latency. */
const MAX_TOKENS = 4_000;
/** Verification must not hang on this. Past the budget the pattern floor stands. */
const TIMEOUT_MS = 20_000;

const FAMILIES: CitationFamily[] = [
  "us-reporter",
  "us-code",
  "us-state",
  "cfr",
  "uk-neutral",
  "uk-act",
  "ecli",
  "celex",
  "eu-instrument",
  "ca-neutral",
  "other",
];

const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["citations"],
  properties: {
    citations: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["id", "raw", "family", "instrument", "pinpoint"],
        properties: {
          id: { type: "string", description: "The id of the passage this citation was found in." },
          raw: {
            type: "string",
            description:
              "The citation exactly as it appears in the passage, character for character, including any bracketed division. Do not tidy, expand or correct it.",
          },
          family: { type: "string", enum: FAMILIES },
          instrument: {
            type: "string",
            description:
              "The authority's identity with any pinpoint REMOVED. '11 U.S.C. § 365(d)(4)' gives '11 U.S.C. § 365'. 'Insolvency Act 1986, s. 178' gives 'Insolvency Act 1986'. 'Regulation (EU) 2016/679, art. 13' gives 'Regulation (EU) 2016/679'. For a case, the citation that identifies it.",
          },
          pinpoint: {
            type: ["string", "null"],
            description:
              "The section, article, rule, schedule or subsection cited, normalised to the form 's 178', 'art 13', 's 365(d)(4)'. Null when the passage cites the authority as a whole.",
          },
        },
      },
    },
  },
} as const;

const SYSTEM = `You extract legal citations from text. You do not judge them, correct them, or comment on them.

Return every citation to a legal authority you can see: cases, statutes, codes, regulations, EU instruments, and European Case Law Identifiers. Include citations that look wrong or invented — deciding that is not your job, and omitting one would hide it from the check that follows.

Rules that matter more than they look:

1. "raw" is verbatim. Copy the characters as they appear. Do not expand "USC" to "U.S.C.", do not add or remove a comma, do not drop a bracketed court division. Something downstream compares this against a source record and needs the original spelling.

2. Separate IDENTITY from PINPOINT. "instrument" names the authority; "pinpoint" is the part of it being cited. This is the distinction that matters most:
   - "11 U.S.C. § 365(d)(4)" → instrument "11 U.S.C. § 365", pinpoint "s 365(d)(4)"
   - "the Insolvency Act 1986, s. 178" → instrument "Insolvency Act 1986", pinpoint "s 178"
   - "section 300 of the Companies Act 2006" → instrument "Companies Act 2006", pinpoint "s 300"
   - "Regulation (EU) 2016/679, art. 13" → instrument "Regulation (EU) 2016/679", pinpoint "art 13"
   - "[2011] EWHC 3422 (Ch)" → instrument "[2011] EWHC 3422 (Ch)", pinpoint null. The bracketed division is part of a UK neutral citation's identity, NOT a pinpoint: (Ch) and (Comm) are different courts.
   - "12 C.F.R. pt. 1026" → instrument "12 C.F.R. pt. 1026", pinpoint null. A CFR part is a whole instrument; a CFR section carries a dot, as in "12 C.F.R. § 1026.1".

3. A leading article is not part of the name. "The Insolvency Act 1986" is the Insolvency Act 1986.

3a. STATE law is "us-state", never "us-code". They resolve against different repositories, and calling a state statute "us-code" sends it to one that has never held a line of state law. Every US state writes its citations differently, so recognise the shape rather than a fixed list:
   - "Tex. Property Code § 92.052" → us-state, instrument "Tex. Property Code § 92.052", pinpoint null
   - "Wis. Stat. § 704.07(2)(a)" → us-state, instrument "Wis. Stat. § 704.07", pinpoint "s 704.07(2)(a)"
   - "720 ILCS 5/12-1" → us-state, instrument "720 ILCS 5/12-1", pinpoint null. Illinois puts the chapter first; it is not a US Code title.
   - "Mass. Gen. Laws ch. 186, § 15B" → us-state, instrument "Mass. Gen. Laws ch. 186", pinpoint "s 15B"
   - "N.Y. Gen. Bus. Law § 349" → us-state
   - "Cal. Code Regs. tit. 8, § 5194" → us-state. A STATE regulation is still us-state, not cfr.
   The test is whether a US state or the District of Columbia is the enacting jurisdiction. "11 U.S.C. § 365" is federal and stays us-code.

4. Do not invent. If the passage cites nothing, return an empty array. Never add an authority the passage does not mention, and never complete a partial citation from your own knowledge.

5. Distinguish a formal citation from a doctrinal label. A bare reference such as "the Fourth Amendment", "the First Amendment", "Article 8 rights", "common law", or "the Human Rights Act framework" is ordinary legal prose, not a citation string. Return it only when the passage supplies a formal identifier that can be checked against an authority record (for example "U.S. Const. amend. IV", "Human Rights Act 1998", or "ECHR art. 8"). Case names, reporter citations, neutral citations, and formally named enactments remain citations under the rules above.

Families: us-reporter (US case reporter cites like 269 B.R. 12), us-code (titles of the US Code), us-state (a US state's statutes, codes or regulations), cfr (FEDERAL regulations only), uk-neutral (UK neutral citations), uk-act (named UK Acts), ecli, celex, eu-instrument (Regulation/Directive/Decision by number), ca-neutral (Canadian neutral citations), other.`;

function isFamily(value: unknown): value is CitationFamily {
  return typeof value === "string" && (FAMILIES as string[]).includes(value);
}

/**
 * Pull the citations out of each passage.
 *
 * Never throws and never rejects. Every failure path returns `ran: false` with a
 * reason, because this is an enhancement to a safety check and an enhancement
 * that can break the check is worse than no enhancement.
 */
export async function extractCitations(
  passages: { id: string; text: string }[],
): Promise<ExtractionResult> {
  const empty = new Map<string, ExtractedCitation[]>();
  const usable = passages.filter((p) => p.text.trim().length > 0);
  if (usable.length === 0) return { byId: empty, ran: false, detail: "nothing to scan" };

  try {
    apiCredential(activeProvider());
  } catch (error) {
    return {
      byId: empty,
      ran: false,
      detail: error instanceof Error ? error.message : "no model credential configured",
    };
  }

  const input = usable.map((p) => `id: ${p.id}\ntext: ${p.text}`).join("\n---\n");

  try {
    const reply = await callModel({
      purpose: "citation",
      instructions: SYSTEM,
      input: `Extract the citations from each passage.\n\n${input}`,
      maxOutputTokens: MAX_TOKENS,
      effort: "low",
      jsonSchema: { name: "legal_citation_extraction", schema: SCHEMA },
      timeoutMs: TIMEOUT_MS,
    });
    const payload = reply.payload;
    if (!reply.ok) throw new Error(payload.error?.message || `citation extraction HTTP ${reply.httpStatus}`);
    const blocks = payload.output?.flatMap((item) => item.content ?? []) ?? [];
    if (blocks.some((block) => block.type === "refusal" || block.refusal)) {
      return { byId: empty, ran: false, detail: "the extraction model declined the request" };
    }
    // A truncated response is unusable, not partially usable: the JSON will not
    // parse, and a half-read list of citations would silently lower recall.
    if (
      payload.status === "incomplete" &&
      /max_output_tokens/i.test(payload.incomplete_details?.reason ?? "")
    ) {
      return { byId: empty, ran: false, detail: "extraction output hit the token ceiling" };
    }

    const text = blocks
      .filter((block) => block.type === "output_text" && typeof block.text === "string")
      .map((block) => block.text!)
      .join("");

    const start = text.indexOf("{");
    const end = text.lastIndexOf("}");
    if (start === -1 || end <= start) {
      return { byId: empty, ran: false, detail: "extraction returned no readable object" };
    }

    const parsed = JSON.parse(text.slice(start, end + 1)) as {
      citations?: Array<Record<string, unknown>>;
    };
    const known = new Set(usable.map((p) => p.id));
    const passageText = new Map(usable.map((p) => [p.id, p.text]));
    const byId = new Map<string, ExtractedCitation[]>();

    for (const row of parsed.citations ?? []) {
      const id = typeof row.id === "string" ? row.id : "";
      const raw = typeof row.raw === "string" ? row.raw.trim() : "";
      const instrument = typeof row.instrument === "string" ? row.instrument.trim() : "";
      // A citation attributed to a passage we did not send is discarded rather
      // than guessed at — the id is how the caller knows which finding to drop.
      if (
        !known.has(id) ||
        !raw ||
        !instrument ||
        !isFamily(row.family) ||
        !passageText.get(id)?.includes(raw)
      ) {
        continue;
      }
      const pinpoint = typeof row.pinpoint === "string" && row.pinpoint.trim() ? row.pinpoint.trim() : null;
      const list = byId.get(id) ?? [];
      list.push({ raw, family: row.family, instrument, pinpoint });
      byId.set(id, list);
    }

    return { byId, ran: true };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { byId: empty, ran: false, detail: message.slice(0, 140) };
  }
}
