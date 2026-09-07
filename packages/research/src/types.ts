// Research MVP — shared types.
// The closed-universe rule lives here: a source can only exist with a provider
// from ALLOWED_PROVIDERS, and the verifier rejects findings citing anything else.

export const ALLOWED_PROVIDERS = [
  "courtlistener",
  "govinfo",
  "ecfr",
  "federalregister",
  "vaquill",
  "openuslaw",
  "canlii",
  "a2aj",
  "justicelaws",
  "legislation",
  "findcaselaw",
  "scotcourts",
  "judiciaryni",
  "eurlex",
  "hudoc",
  "officialus",
] as const;

export type ProviderId = (typeof ALLOWED_PROVIDERS)[number];

// "eu" is the European bucket as a lawyer scans it, not a statement about
// membership: it carries EU law and CJEU judgments from EUR-Lex alongside
// Strasbourg judgments from HUDOC, which are Council of Europe, not EU. The
// provider labels keep that distinction visible where it matters.
export type Jurisdiction = "us" | "ca" | "uk" | "eu";

export const ALL_JURISDICTIONS: Jurisdiction[] = ["us", "ca", "uk", "eu"];

/**
 * Jurisdictions the product will not yet claim to cover.
 *
 * Canada is here on coverage, not capability. The pieces work — Justice Laws
 * carries federal statutes in full, A2AJ carries full-text judgments across 29
 * collections, and CanLII resolves citations — but the map has holes a lawyer
 * would fall into. A2AJ has the Ontario Court of Appeal and NOT the Ontario
 * Superior Court, so the trial court of the largest province is absent; Alberta,
 * Quebec, Manitoba and Saskatchewan have no case coverage at all; and most
 * collections begin around 2000. CanLII would close the gap but its API is
 * metadata only, so it can verify a citation and never evidence a proposition.
 *
 * A jurisdiction that answers confidently on a Federal Court immigration point
 * and silently knows nothing about an Ontario contract dispute is worse than
 * one that says "not yet", so it is offered as neither until the map is honest.
 * The providers stay wired and tested; removing "ca" from this list is the
 * whole of turning them on.
 */
export const COMING_SOON_JURISDICTIONS: Jurisdiction[] = ["ca"];

/**
 * Jurisdictions reached by implication rather than by choice, and what pulls
 * them in.
 *
 * Europe is not a separate question for a UK matter. The European Convention on
 * Human Rights is domesticated by the Human Rights Act 1998 — Strasbourg
 * authority is UK law, not foreign law — so a UK run that omits HUDOC is
 * under-retrieving on a question of UK law, and it does so silently. Asking the
 * user to tick "Europe" made correct retrieval depend on them already knowing
 * the Convention is in play, which is the knowledge the tool exists to supply.
 *
 * EUR-Lex rides along on the same tick. Post-Brexit it bites only on assimilated
 * EU law, so it earns its place less often than HUDOC does — but the choice is
 * between running it on UK matters and never running it at all, and a licensed
 * repository that answers on retained EU law is worth a sweep. If the noise
 * proves real, the fix is to gate it on the plan's governing systems in
 * `providerAppliesToSystems`, not to hand the question back to the user.
 */
export const IMPLIED_JURISDICTIONS: Partial<Record<Jurisdiction, Jurisdiction[]>> = {
  uk: ["eu"],
};

/** Reachable only by implication — never offered as a choice of its own. */
export const IMPLIED_ONLY_JURISDICTIONS: Jurisdiction[] = [
  ...new Set(Object.values(IMPLIED_JURISDICTIONS).flat()),
];

/** What a user may actually search. The picker shows the rest, disabled. */
export const SELECTABLE_JURISDICTIONS: Jurisdiction[] = ALL_JURISDICTIONS.filter(
  (j) => !COMING_SOON_JURISDICTIONS.includes(j) && !IMPLIED_ONLY_JURISDICTIONS.includes(j),
);

export function isComingSoon(jurisdiction: Jurisdiction): boolean {
  return COMING_SOON_JURISDICTIONS.includes(jurisdiction);
}

/** Which selectable jurisdiction, if any, brings this one along. */
export function impliedBy(jurisdiction: Jurisdiction): Jurisdiction | undefined {
  return (Object.keys(IMPLIED_JURISDICTIONS) as Jurisdiction[]).find((source) =>
    IMPLIED_JURISDICTIONS[source]?.includes(jurisdiction),
  );
}

/**
 * The jurisdictions a run actually covers, given what the user chose.
 *
 * Applied at the API boundary so that everything downstream — the sweep filter,
 * the query expansion, and the run record shown to the user — agrees on one set.
 * The run therefore reports that it searched Europe, because it did; a receipt
 * that named only the ticked jurisdictions would understate the search as badly
 * as the old behaviour overstated the user's knowledge.
 */
export function withImpliedJurisdictions(
  selected: readonly Jurisdiction[],
): Jurisdiction[] {
  const out = new Set(selected);
  for (const jurisdiction of selected) {
    for (const implied of IMPLIED_JURISDICTIONS[jurisdiction] ?? []) out.add(implied);
  }
  return ALL_JURISDICTIONS.filter((j) => out.has(j) && !isComingSoon(j));
}

export type SourceType = "case" | "statute" | "regulation";

/**
 * Provider metadata worth showing a reader — and deliberately NOT evidence.
 *
 * HUDOC records which Convention articles a case engaged and its one-line
 * conclusion. That is real, useful information for someone deciding whether to
 * open a judgment, but it is not the court's reasoning. It is kept out of the
 * evidence block the model reads, out of `isSubstantive`, and out of the
 * verifier, so nothing here can ever be paraphrased as a holding.
 */
export type SourceNote = {
  label: string;
  value: string;
};

export type LegalSource = {
  /** Official-origin identity evidence; never a claim of present legal validity. */
  officialProvenance?: {
    publisher: string; system: "us-fed" | "us-state"; state?: string;
    retrievedAt: string; sha256: string; identityQuote: string; operativeQuote?: string; versionQuote?: string;
    identityMethod: "model-and-exact-spans";
  };
  id: string;
  provider: ProviderId;
  jurisdiction: Jurisdiction;
  type: SourceType;
  title: string;
  citation?: string;
  /** Provider-supplied parallel reporters used for exact identity matching. */
  parallelCitations?: string[];
  court?: string;
  /** Provider-reported docket number used to disambiguate same-caption cases. */
  docketNumber?: string;
  date?: string;
  url: string;
  excerpt: string;
  /**
   * Territorial extent exactly as the instrument declares it — "E+W", "E+W+S",
   * "N.I." — where the repository publishes it. Present today only on UK
   * legislation, which carries it as CLML's RestrictExtent.
   *
   * This is DECLARED law, not an inference from a title or a URL, and that is
   * the whole point of keeping it: `jurisdiction: "uk"` is a bucket of four
   * legal systems, and the alternative to reading this attribute is guessing
   * between them. Absent means the repository did not say, which is not the
   * same as "applies everywhere" and must not be read as it.
   */
  extent?: string;
  /** Shown on the desk only. Never sent to the model — see SourceNote. */
  meta?: SourceNote[];
  /**
   * How many later authorities cite this one, where the repository knows.
   *
   * Unlike `meta`, this DOES influence what the model reads: it nudges the
   * relevance ordering, so that two sources matching the question equally well
   * are not treated as equally useful when one has been followed fifty times
   * and the other never. It is still never quoted, cited, or shown to the
   * model as text.
   */
  citedBy?: number;
  /** Court-reported publication/precedential status, when supplied. */
  precedentialStatus?: string;
  /** Provider-native document id used for precise follow-up retrieval. */
  providerDocumentId?: string;
  /** Provider-native cluster/container id when it differs from the document. */
  providerClusterId?: string;
  /** Provider-native court id; unlike the display name this is stable for filtering. */
  providerCourtId?: string;
  /** Whether `excerpt` is evidence text or search/discovery metadata. */
  textCompleteness?: "full" | "passage" | "snippet" | "metadata-only" | "unknown";
  /** How this source entered the run; targeted means an exact named authority. */
  retrievalMode?: "search" | "targeted" | "citation-graph";
  /**
   * Evidence-backed research roles assigned by a reviewed resolver/reviewer.
   * Never inferred from a few matching words in opinion text.
   */
  authorityRoles?: AuthorityCategory[];
  /** Provenance for explicit authority-role classification. */
  authorityRoleReview?: {
    basis: "reviewed-seed" | "reviewed-source";
    reviewedAt: string;
    note: string;
    /** Doctrine concepts for which the role was actually reviewed. */
    applicableConcepts: string[];
    /** Jurisdiction/forum tokens in which a controlling role is binding. */
    bindingScope?: string[];
  };
};

export type SweepStatus =
  | "ok"
  /**
   * The repository answered, and had nothing. This is the only status that means
   * "no such law here", and it is reserved for a call that actually succeeded.
   */
  | "empty"
  /** Some phrasings failed. What came back is real but incomplete — not "nothing". */
  | "partial"
  | "error"
  | "not_connected"
  /** Reachable, but the licence does not cover what this engine would do to it. */
  | "not_licensed"
  | "skipped";

export type Sweep = {
  provider: ProviderId;
  label: string;
  jurisdiction: Jurisdiction;
  status: SweepStatus;
  found: number;
  ms: number;
  detail?: string;
  /** How many of the phrasings issued to this repository failed outright. */
  failed?: number;
  /** How many were issued, so `failed` can be read as a proportion. */
  issued?: number;
  /** Exact provider queries issued, for a reproducible retrieval receipt. */
  queries?: string[];
  /** Returned records carrying evidence-grade text after deepening. */
  substantiveFound?: number;
  /** Returned records that remain discovery metadata/snippets only. */
  metadataOnly?: number;
};

/**
 * A sweep whose result cannot be read as an absence of law.
 *
 * Used to stop the engine reporting "the repositories returned no authority"
 * when the truth is that some of them never answered. That sentence, shown to a
 * lawyer, is the most damaging thing this system could get wrong: it invites
 * them to conclude there is no authority on a point when nobody looked.
 */
export function isDegraded(sweep: Sweep): boolean {
  return (
    sweep.status === "error" ||
    sweep.status === "partial" ||
    sweep.status === "not_connected" ||
    sweep.status === "not_licensed"
  );
}

export type Finding = {
  text: string;
  sourceIds: string[];
  adverse: boolean;
  issueId?: string;
  propositionKind?: PropositionKind;
};

export const PROPOSITION_KINDS = [
  "governing-rule",
  "element",
  "exception-defense",
  "procedure",
  "remedy",
  "application",
  "adverse-authority",
  "uncertainty",
] as const;
export type PropositionKind = (typeof PROPOSITION_KINDS)[number];

export type PropositionCoverage = {
  issueId: string;
  required: PropositionKind[];
  present: PropositionKind[];
  missing: PropositionKind[];
  state: "incomplete" | "provisional" | "passage-supported" | "verified";
};

export type PropositionCheck = {
  index: number;
  supported: boolean;
  reason: string;
  supportingQuote: string;
};

export type DroppedFinding = {
  text: string;
  reason: string;
};

// The memo is the same research rendered as a document. The model supplies the
// prose and, per proposition, WHICH sources back it — never a citation string.
// Numbering, supra forms and citation formatting are computed in code, so the
// document's citations cannot be hallucinated even in principle.
export type MemoProposition = {
  text: string;
  sourceIds: string[];
  issueId?: string;
  propositionKind?: PropositionKind;
};

export type Memo = {
  title: string;
  paragraphs: MemoProposition[][];
};

/** The continuous-prose reasoning order requested by the lawyer. */
/**
 * IRAC and ILAC both end with the conclusion; CREAC opens with it. ILAC's "Law"
 * covers statute and case law together rather than a single rule, and is the
 * form commonly expected in the UK.
 */
export type OutputStructure = "irac" | "ilac" | "creac";

// What retrieval actually did, so the UI can show it rather than assert it.
export type Retrieval = {
  officialFallback?: import("./web-authority-retrieval").OfficialFallbackReceipt;
  categoryRetry?: { passes: number; issues: number; added: number };
  /** Concept ids from the vocabulary map that matched the question. */
  concepts: string[];
  /**
   * Legal systems actually engaged by the run. This may add a system needed by
   * a reviewed, exact concept authority (for example state predicate law in a
   * federal immigration analysis); it never admits ordinary cross-system hits.
   */
  engagedSystems?: import("./legal-system").LegalSystem[];
  /** The search strings actually issued. */
  queries: string[];
  /**
   * What kind of search each of those queries was, and what it yielded.
   *
   * A query count alone cannot distinguish looking up the governing section by
   * citation from firing paraphrases at a relevance ranker. A route with zero
   * issued queries is a route the run never took, which is not the same finding
   * as a route that was taken and returned nothing.
   */
  queryRoutes?: import("./query-routing").QueryRouteMetric[];
  /** Documents whose full text was fetched and reduced to passages. */
  deepened: number;
  /** Documents that carry text a model can reason from. */
  usable: number;
  /** Documents retrieved in total. */
  retrieved: number;
  /**
   * Authorities the lawyer named and the engine went and fetched directly,
   * with whether each one actually arrived.
   *
   * Reported rather than assumed, because a named provision that failed to
   * resolve is the one outcome a reader must not have to infer from silence.
   */
  targeted?: { citation: string; resolved: boolean; detail?: string }[];
  /** Governing provisions fetched from a reviewed concept-to-authority map. */
  discoveredAuthorities?: { citation: string; resolved: boolean; detail?: string }[];
  /**
   * The web scout's arithmetic, and deliberately only its arithmetic.
   *
   * A scouted lead is a name the open web offered, not an authority. It becomes
   * an authority only through repository retrieval or verified official text, at which
   * point it is an ordinary source and appears with the rest. A lead that does
   * not resolve is discarded, and its citation string appears NOWHERE — not
   * here, not in the memo's research limits, not in a log a reader might see.
   * The counts remain so the lane's precision can be measured over runs without
   * any unverified citation surviving the run that produced it.
   */
  webScout?: {
    /** Hosted searches the model ran across both passes. */
    searches: number;
    /** Leads proposed by the model. */
    proposed: number;
    /** …of those, leads that survived screening and were sent for fetching. */
    attempted: number;
    /** …of those, leads an approved repository actually returned text for. */
    resolved: number;
    /** Issues the sweep left empty, which the second pass was aimed at. */
    gapIssues: number;
    /** Why the lane produced nothing, when it produced nothing. */
    detail?: string;
  };
  /**
   * Documents whose full text was NOT fetched because a repository's rate limit
   * was reached, not because they were irrelevant.
   *
   * Counted so the desk can say so. A source that arrived as a case name and a
   * citation, with no text behind it, looks identical to one whose text simply
   * had nothing useful in it — and a lawyer reading a thin result needs to know
   * which of those happened. Same rule as `isDegraded`: a limit we hit must
   * never read as an absence of law.
   */
  deepenSkipped?: number;
  /** Provider calls issued, against the run's ceiling. See PROVIDER_CALL_BUDGET. */
  providerCalls?: { issued: number; budget: number };
  /** Safe rate-limit state for operators and certification artifacts. */
  providerRateLimit?: import("./providers/rate-limit-metadata").ProviderRateLimitMetadata;
  /** Bounded citation-graph expansion over resolved full opinions. */
  citationGraph?: import("./citation-graph").CitationGraphReceipt;
  /**
   * Sources dropped because they belong to a legal system this matter does not
   * engage — the Northern Irish Order in an English matter, the Oregon decision
   * in a federal one. Counted, not hidden: a filter nobody can see is a filter
   * nobody can question.
   */
  offSystem?: number;
  /** Coverage is owned by a confirmed issue, never inferred from a global pool. */
  issueCoverage?: IssueCoverage[];
  /** Post-synthesis proposition completeness; only an independent verifier may mark verified. */
  propositionCoverage?: PropositionCoverage[];
};

export type IssueCoverageStatus =
  | "covered"
  | "thin"
  | "uncovered"
  | "provider-failed"
  | "budget-exhausted";

export type IssueCoverage = {
  issueId: string;
  question: string;
  queries: string[];
  sourceIds: string[];
  usableSourceIds: string[];
  status: IssueCoverageStatus;
  /** Category-level research contract. Present on candidates using authority-plan-v1. */
  authorityPlan?: AuthorityPlanIssue;
};

export const AUTHORITY_CATEGORIES = [
  "governing-text",
  "controlling-authority",
  "later-applications",
  "adverse-authority",
  "burden-standard",
  "procedure-remedy",
  "factual-unknowns",
] as const;

export type AuthorityCategory = (typeof AUTHORITY_CATEGORIES)[number];
export type AuthorityCategoryStatus =
  | "satisfied"
  | "missing"
  | "provider-failed"
  | "budget-exhausted"
  | "not-applicable";

export type AuthorityCategoryResult = {
  category: AuthorityCategory;
  required: boolean;
  queries: string[];
  sourceIds: string[];
  status: AuthorityCategoryStatus;
  /** Observable reason for a terminal state; never a claim that law does not exist. */
  detail?: string;
  /**
   * How the sources filling this category earned their role.
   *
   * A satisfied category is not self-describing: "controlling authority found"
   * means one thing when a lawyer read the official reporter text and assigned
   * the role, and a weaker thing when an automated screen matched a form of
   * words in whatever the search returned. Both are legitimate inputs; conflating
   * them in the receipt is what would not be.
   */
  basis?: ("reviewed-seed" | "reviewed-source")[];
};

export type AuthorityPlanIssue = {
  version: "authority-plan-v1";
  issueId: string;
  question: string;
  jurisdiction: string;
  concepts: string[];
  categories: AuthorityCategoryResult[];
  readyForSynthesis: boolean;
  reviewers: {
    hierarchy: "pass" | "fail";
    adverseAuthority: "pass" | "fail";
    validityAndTreatment: "pass" | "fail";
    coverage: "pass" | "fail";
  };
  reviewFindings?: import("./authority-review").AuthorityReviewFinding[];
  /**
   * Observable retrieval accounting for this issue.
   *
   * Kept beside the categories because a green plan and a thin plan can look
   * identical from the category list alone: both say "satisfied". These numbers
   * are what distinguish an issue answered from full primary text reviewed at
   * source level from one answered by an automated text screen over whatever a
   * search happened to return.
   */
  metrics?: AuthorityPlanMetrics;
  /**
   * Mandatory categories the run proceeded WITHOUT, having searched and found
   * nothing. Never a provider failure — that still vetoes. Every entry here
   * must reach the reader: a gap the memo does not name is a gap the memo hides.
   */
  disclosedGaps?: AuthorityCategory[];
};

export type AuthorityPlanMetrics = {
  /** Sources attributed to this issue, before any usability filter. */
  sourcesConsidered: number;
  /** …of those, the ones carrying evidence-grade primary text. */
  sourcesWithPrimaryText: number;
  /** Roles taken from a source-level reviewed seed. */
  rolesFromReviewedSeed: number;
  /** Roles taken from the automated full-text screen. */
  rolesFromTextReview: number;
  /** Mandatory authority categories filled, out of those required. */
  categoriesSatisfied: number;
  /** …of the unsatisfied, how many proceeded as disclosed gaps. */
  categoriesDisclosed?: number;
  categoriesRequired: number;
  /** Category queries this plan asked for, whether or not they were issued. */
  categoryQueries: number;
};

/**
 * A precondition that stopped the run — not a crash. These are shown to the
 * user as an explanation and a next step, never as a stack trace.
 */
export type ProblemCode =
  | "invalid_question"
  | "no_credential"
  | "billing"
  | "rate_limited"
  | "no_evidence"
  | "thin_evidence"
  | "provider_failure"
  | "unknown";

export type ResearchProblem = {
  code: ProblemCode;
  /** One line, plain language, no jargon. */
  title: string;
  /** What actually happened, in terms the reader can act on. */
  detail: string;
  /** What to do about it. Omitted when there is nothing the user can do. */
  remedy?: string;
  /** Whether asking again, unchanged, could succeed. */
  retryable: boolean;
};

export type Verification = {
  kept: number;
  dropped: DroppedFinding[];
  usCitationsChecked: number;
  usCitationsUnmatched: string[];
  /**
   * Which citation scan ran. Pattern matching is the floor and always runs; the
   * model-assisted extractor widens recall over the long tail of citation
   * spellings but can be unavailable, and a check that quietly does less than it
   * did yesterday is exactly the thing this product should state rather than hide.
   */
  citationScan?: "patterns+model" | "patterns-only";
  /** Why the model-assisted scan did not run. Absent when it did. */
  citationScanDetail?: string;
  propositionVerification?: "model" | "unavailable";
  propositionChecks?: PropositionCheck[];
  propositionVerifierModel?: string;
};

export type ResearchRun = {
  /** Post-verification delivery state, independent of provider availability. */
  delivery?: ResearchDelivery;
  question: string;
  jurisdictions: Jurisdiction[];
  startedAt: string;
  ms: number;
  sweeps: Sweep[];
  sources: LegalSource[];
  findings: Finding[];
  memo?: Memo;
  retrieval?: Retrieval;
  problem?: ResearchProblem;
  verification: Verification;
  insufficient: boolean;
  insufficientReason?: string;
  model: string;
  refused?: boolean;
  /**
   * Receipt for this survey's evidence, so the brief can be written from it
   * without sweeping every repository a second time. Opaque and server-minted:
   * presenting it retrieves evidence, it can never nominate any.
   */
  runToken?: string;
  /** Durable database receipt for the exact versioned authority universe. */
  durableReceiptId?: string;
  /** Honest limits on what that receipt can reproduce under provider policy. */
  durableReceiptLimitations?: string[];
  /** True when the brief was written from a survey's evidence rather than a re-sweep. */
  evidenceReused?: boolean;
  /** Requested organisation for this saved memo; evidence and citations stay unchanged. */
  outputStructure?: OutputStructure;
};

export type ResearchDelivery = {
  status: "answer" | "limited-answer" | "no-answer";
  verifiedPropositions: number;
  sourceCount: number;
  notes: { kind: "provider" | "scope" | "verification" | "version"; text: string }[];
};

/**
 * Why a repository is or is not usable right now.
 *
 * `connected` alone could not express this. A repository can be perfectly
 * reachable, need no key at all, and still be one this engine must not touch —
 * Find Case Law is reachable and unlicensed for computational use, and Canada's
 * three are connected and deliberately withheld on coverage. Collapsing those
 * into "connected" is how a count of ten repositories comes to be shown for a
 * product that can search seven.
 */
export type Availability =
  /** Reachable, licensed, and in a jurisdiction we offer. Counts as coverage. */
  | "searchable"
  /** Would work, but no credential is configured. */
  | "needs_key"
  /** Reachable and credentialed, but the licence does not permit our use. */
  | "needs_licence"
  /** Withheld deliberately — the jurisdiction is not offered yet. */
  | "coming_soon";

export type ProviderStatus = {
  provider: ProviderId;
  label: string;
  jurisdiction: Jurisdiction;
  covers: string;
  /** Credentials and reachability only. Orthogonal to whether we may use it. */
  connected: boolean;
  availability: Availability;
  detail: string;
};
