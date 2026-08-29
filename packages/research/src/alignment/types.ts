import type { Jurisdiction } from "../types";
import type { LegalSystem } from "../legal-system";

/**
 * An authority the LAWYER named, broken into the parts a repository can resolve.
 *
 * Two rules govern this type, and both matter more than they look.
 *
 * IT IS PARSED BY THE MODEL, NOT BY A PATTERN. "11 U.S.C. § 365", "s 365 of the
 * Bankruptcy Code" and "section 178 Insolvency Act" are the same three fields
 * wearing different clothes, and a regex that survives contact with all of them
 * is a regex nobody can maintain. The alignment call is already happening and
 * already reads the instruction, so it fills these fields as structured output.
 *
 * IT MAY ONLY CONTAIN WHAT THE USER SUPPLIED. `assertNoIntroducedAuthorities`
 * still runs over the whole plan, so the model cannot use this field as a side
 * door to name a statute it merely thinks is relevant. That is the point: a
 * citation the lawyer wrote is an instruction to go and read it, and a citation
 * the model produced is a hallucination with somewhere to go.
 */
export type NamedAuthority = {
  /** As a lawyer would cite it, for display and for the retrieval report. */
  citation: string;
  kind: "us-code" | "us-state" | "us-case" | "cfr" | "uk-legislation" | "other";
  /** Code or CFR title number — "11" in 11 U.S.C. § 365. */
  title?: string;
  /** The provision within it — "365", "178", "1026.36". */
  provision?: string;
  /** For UK legislation, the instrument's short title: "Insolvency Act 1986". */
  instrument?: string;
  /** Canonical case name for exact case discovery. */
  caseName?: string;
};

export const ANALYSIS_MODES = [
  "predictive",
  "advisory",
  "advocacy",
  "comparative",
  "academic",
] as const;

export type AnalysisMode = (typeof ANALYSIS_MODES)[number];

export const ALIGNMENT_RECOMMENDATIONS = [
  "proceed",
  "confirm",
  "clarification-required",
] as const;

export type AlignmentRecommendation =
  (typeof ALIGNMENT_RECOMMENDATIONS)[number];

export type AlignmentFact = {
  id: string;
  text: string;
  origin: "user-supplied" | "system-assumption";
  material: boolean;
};

export type AlignmentIssue = {
  id: string;
  question: string;
  material: boolean;
  rationale: string;
  /**
   * The query to put to the case index for this issue, written by the model.
   *
   * Empty when alignment did not supply one, which is not an error: the engine
   * falls back to distilling the issue text itself. That fallback is the path
   * that produced "Daubert controlling supreme court fifth circuit apply
   * daubert expert testimony federal" — half of it scaffolding, half of it a
   * court name the query was already filtered to — which is why a model that
   * knows what the index is gets first refusal.
   */
  searchQuery?: string;
  /**
   * The query for the STATUTE and REGULATION repositories, which want something
   * different again: govinfo ORs every term it is given, so a sentence there
   * matches any document sharing one common word. Measured on an FLSA run —
   * 45 statute and regulation results, none of them about the exemption, and
   * `14 U.S.C. § 102` (Coast Guard) among them.
   *
   * Empty falls back to the issue prose, which is what produced that result.
   */
  statuteQuery?: string;
};

export type AlignmentAmbiguity = {
  id: string;
  question: string;
  whyItMatters: string;
  blocking: boolean;
};

export type AlignmentPlan = {
  schemaVersion: "alignment-v2";
  /** A corridor name for this matter. Short, specific, no trailing stop. */
  matterTitle: string;
  understanding: string;
  jurisdictions: Jurisdiction[];
  /**
   * The legal systems that actually govern, inside the country buckets above.
   *
   * THIS FIELD IS THE FIX. The alignment step was already resolving this
   * correctly in prose — "the law and courts of England and Wales, rather than
   * Scotland or Northern Ireland" — and `jurisdictions` had nowhere to put it,
   * so the answer went into a free-text assumption and was discarded before
   * retrieval ever ran. Retrieval then searched the raw question and returned
   * The Insolvency (Northern Ireland) Order 1989 for a Birmingham warehouse.
   *
   * Constrained to the systems the selected buckets can contain, and editable by
   * the lawyer at the confirm step: it is a legal conclusion, so the last word
   * belongs to the person signing the advice.
   */
  governingSystems: LegalSystem[];
  /**
   * The forum, where the matter has one — "Ninth Circuit", "D. Ariz.".
   *
   * Free text on purpose. It is used to prefer the forum's own authority, never
   * to exclude, so an unrecognised value costs nothing.
   */
  forum?: string;
  /** Authorities the LAWYER named, for direct retrieval. See NamedAuthority. */
  namedAuthorities: NamedAuthority[];
  clientPerspective: string;
  proceduralPosture: string;
  asOfDate: string;
  outputMode: AnalysisMode;
  suppliedFacts: AlignmentFact[];
  assumptions: AlignmentFact[];
  proposedIssues: AlignmentIssue[];
  exclusions: string[];
  ambiguities: AlignmentAmbiguity[];
  recommendation: AlignmentRecommendation;
};

export type AlignmentResponse = {
  plan: AlignmentPlan;
  model: string;
  usage?: {
    inputTokens: number;
    outputTokens: number;
    totalTokens: number;
  };
};

export type ResearchConversationMessage = {
  id: string;
  role: "user" | "assistant";
  text: string;
};

export type AlignmentAction = "clarify" | "confirm" | "ready";

export type AlignmentTurnResponse = AlignmentResponse & {
  message: ResearchConversationMessage;
  action: AlignmentAction;
  approvalToken?: string;
};
