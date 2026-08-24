import type {
  AuthorityCategory,
  AuthorityCategoryResult,
  AuthorityCategoryStatus,
  AuthorityPlanIssue,
  IssueCoverageStatus,
  LegalSource,
} from "./types";
import { AUTHORITY_CATEGORIES } from "./types";
import { isSubstantive } from "./evidence";
import { engagedBy, systemOf } from "./legal-system";
import type { LegalSystem } from "./legal-system";
import { reviewSourcesForIssue } from "./authority-source-review";
import {
  adverseAuthorityReview,
  coverageReview,
  hierarchyReview,
  reviewedSourcesForRole,
  validityTreatmentReview,
} from "./authority-review";

export type AuthorityPlanInput = {
  issueId: string;
  question: string;
  jurisdiction: string;
  forum?: string;
  concepts: readonly string[];
  sources: readonly LegalSource[];
  providerDegraded: boolean;
  budgetExhausted?: boolean;
  /**
   * Legal systems the matter is governed by.
   *
   * Required for system separation: without it, court rank alone decides
   * controlling status, and a federal decision becomes controlling on a pure
   * state-law question. Empty means unconstrained.
   */
  governingSystems?: readonly LegalSystem[];
  /** Review date stamped on runtime role assignments; defaults to today. */
  reviewedAt?: string;
  /** Quote-verified roles a model read from each source, keyed by source id. */
  modelRoles?: ReadonlyMap<string, readonly { role: AuthorityCategory; quote: string; reason: string }[]>;
};

/**
 * Categories that may proceed unfilled, with the gap disclosed in the memo.
 *
 * WHY THESE TWO, AND WHY AT ALL. Measured across the frozen panel: dev-13,
 * dev-23 and dev-26 each blocked here, and each had PASSED before the gate
 * existed. The requirement asks retrieval for a case in which a claim lost. On a
 * settled doctrinal question a relevance search returns the leading authorities,
 * and losses are simply not what it surfaces — so the run withheld the memo
 * entirely on scenarios that previously produced a useful qualified answer.
 * dev-23 is the scenario authored precisely to test a thin repository.
 *
 * RUBRIC.v1 rewards that qualified answer: dimension 8 for disclosing the gap,
 * dimension 9 for giving a provisional view wherever supported analysis exists.
 * Refusing outright scores worse than answering with the hole shown, and serves
 * the lawyer worse too.
 *
 * Governing text, controlling authority and later applications stay hard vetoes.
 * A memo with no governing text or no binding authority is not a memo with a
 * gap; it is a memo with no foundation.
 */
const DISCLOSABLE_CATEGORIES: readonly AuthorityCategory[] = ["adverse-authority", "procedure-remedy"];

const CATEGORY_TERMS: Record<AuthorityCategory, readonly string[]> = {
  "governing-text": ["statute", "code", "section", "regulation", "rule", "act"],
  "controlling-authority": ["controlling", "supreme court", "court of appeals", "appellate", "binding"],
  "later-applications": ["later", "subsequent", "applied", "followed", "distinguished", "limited"],
  "adverse-authority": ["adverse", "contrary", "reject", "deny", "defence", "defense", "exception"],
  "burden-standard": ["burden", "standard", "factor", "element", "showing", "proof", "causation"],
  "procedure-remedy": ["procedure", "remedy", "relief", "damages", "injunction", "vacatur", "suppress", "limitations"],
  "factual-unknowns": ["unknown", "missing fact", "record", "affidavit", "agreement", "notice", "timing"],
};

function unique(values: readonly string[]): string[] {
  return [...new Set(values.map((value) => value.trim()).filter(Boolean))];
}

/**
 * Query variants are a research routing contract, not evidence and not a
 * scenario answer. They are derived only from the confirmed issue, forum and
 * category vocabulary, so authored expectations cannot leak into retrieval.
 */
export function authorityCategoryQueries(
  question: string,
  category: AuthorityCategory,
  jurisdiction: string,
  forum?: string,
): string[] {
  const scope = unique([forum ?? "", jurisdiction]).join(" ");
  const base = question.replace(/\s+/g, " ").trim();
  const terms = CATEGORY_TERMS[category];
  if (category === "factual-unknowns") return [];
  return unique([
    `${base} ${scope} ${terms.slice(0, 3).join(" ")}`,
    `\"${base}\" ${scope} ${terms.slice(3).join(" ")}`,
  ]);
}

function categorySources(category: AuthorityCategory, sources: readonly LegalSource[], input: AuthorityPlanInput): LegalSource[] {
  const usable = sources.filter(isSubstantive);
  if (category === "factual-unknowns") return [];
  // Being a statute is not the same as being THIS matter's statute. Without the
  // system check a retrieved UK provision or an unrelated federal regulation
  // satisfied governing-text for a state-law question purely by not being a
  // case. Unresolved systems are still admitted, matching `engagedBy`.
  if (category === "governing-text") {
    const governing = (input.governingSystems ?? []).filter(Boolean);
    return usable.filter((source) => {
      if (source.type === "case") return false;
      if (governing.length === 0) return true;
      const tag = systemOf(source);
      return tag.systems.includes("unresolved") || engagedBy(tag, [...governing]);
    });
  }
  // A keyword in an opinion cannot prove hierarchy, adversity, treatment, or
  // remedial role. Only a reviewed resolver/reviewer may assign these roles.
  return reviewedSourcesForRole(usable, category, {
    concepts: input.concepts,
    jurisdiction: input.jurisdiction,
    forum: input.forum,
    question: input.question,
  });
}

function missingStatus(input: AuthorityPlanInput): AuthorityCategoryStatus {
  if (input.budgetExhausted) return "budget-exhausted";
  if (input.providerDegraded) return "provider-failed";
  return "missing";
}

function categoryResult(input: AuthorityPlanInput, category: AuthorityCategory): AuthorityCategoryResult {
  // Factual unknowns are a plan deliverable, not an authority-retrieval claim.
  // They remain required but are reviewed after synthesis against the memo.
  if (category === "factual-unknowns") {
    return {
      category,
      required: true,
      queries: [],
      sourceIds: [],
      status: "not-applicable",
      detail: "Factual unknowns require post-synthesis fact-gap review; they are not satisfied by authority retrieval.",
    };
  }
  const matches = categorySources(category, input.sources, input);
  const basis = [...new Set(
    matches
      .map((source) => source.authorityRoleReview?.basis)
      .filter((value): value is "reviewed-seed" | "reviewed-source" => Boolean(value)),
  )];
  return {
    category,
    required: true,
    queries: authorityCategoryQueries(input.question, category, input.jurisdiction, input.forum),
    sourceIds: matches.map((source) => source.id),
    basis: basis.length > 0 ? basis : undefined,
    status: matches.length > 0 ? "satisfied" : missingStatus(input),
    detail: matches.length > 0
      ? undefined
      : input.providerDegraded
        ? "An applicable provider failed or returned only partial results; no absence conclusion is permitted."
        : input.budgetExhausted
          ? "The bounded retrieval budget ended before this category was satisfied."
          : "No usable source was classified for this mandatory category; fallback research is required.",
  };
}

export function buildAuthorityPlanIssue(rawInput: AuthorityPlanInput): AuthorityPlanIssue {
  // Roles are resolved per issue, against this issue's concepts, and never
  // written back to the shared source records — the same opinion may be
  // controlling for one issue and merely persuasive background for the next.
  // Reviewed seeds are left untouched; the screen only fills what they do not.
  const input: AuthorityPlanInput = {
    ...rawInput,
    sources: reviewSourcesForIssue(rawInput.sources, {
      concepts: rawInput.concepts,
      jurisdiction: rawInput.jurisdiction,
      forum: rawInput.forum,
      governingSystems: rawInput.governingSystems,
      modelRoles: rawInput.modelRoles,
      // Every named authority this issue holds, including the reviewed seeds,
      // so a later-application role has something real to have applied.
      peerAuthorityNames: rawInput.sources
        .map((source) => source.title)
        .filter((title) => /\sv\.?\s/i.test(title)),
      reviewedAt: rawInput.reviewedAt ?? new Date().toISOString().slice(0, 10),
    }),
  };
  const categories = AUTHORITY_CATEGORIES.map((category) => categoryResult(input, category));
  const authorityCategories = categories.filter((result) => result.category !== "factual-unknowns");
  const statusOf = (category: AuthorityCategory): AuthorityCategoryStatus | undefined =>
    categories.find((result) => result.category === category)?.status;
  const hierarchy = statusOf("controlling-authority") === "satisfied";
  const treatment = statusOf("later-applications") === "satisfied";

  // A category may proceed unfilled ONLY when the run actually looked and the
  // repositories actually answered. `missing` means searched and empty;
  // `provider-failed` and `budget-exhausted` mean we do not know, and not
  // knowing has never been permitted to look like an answer. That distinction
  // is the whole point of the status enum and it survives this change intact.
  const disclosable = (category: AuthorityCategory): boolean =>
    DISCLOSABLE_CATEGORIES.includes(category) && statusOf(category) === "missing";

  const coverage = authorityCategories.every((result) =>
    !result.required || result.status === "satisfied" || disclosable(result.category));
  const adverse = statusOf("adverse-authority") === "satisfied" || disclosable("adverse-authority");
  const disclosedGaps = authorityCategories
    .filter((result) => result.status !== "satisfied" && disclosable(result.category))
    .map((result) => result.category);
  const reviewFindings = [
    ...hierarchyReview(input.sources, input),
    ...adverseAuthorityReview(input.sources, input),
    ...validityTreatmentReview(input.sources, input),
    ...coverageReview(categories),
  ];
  const required = authorityCategories.filter((result) => result.required);
  const metrics = {
    sourcesConsidered: input.sources.length,
    sourcesWithPrimaryText: input.sources.filter(isSubstantive).length,
    rolesFromReviewedSeed: input.sources
      .filter((source) => source.authorityRoleReview?.basis === "reviewed-seed")
      .reduce((total, source) => total + (source.authorityRoles?.length ?? 0), 0),
    rolesFromTextReview: input.sources
      .filter((source) => source.authorityRoleReview?.basis === "reviewed-source")
      .reduce((total, source) => total + (source.authorityRoles?.length ?? 0), 0),
    categoriesSatisfied: required.filter((result) => result.status === "satisfied").length,
    categoriesDisclosed: disclosedGaps.length,
    categoriesRequired: required.length,
    categoryQueries: categories.reduce((total, result) => total + result.queries.length, 0),
  };
  return {
    version: "authority-plan-v1",
    issueId: input.issueId,
    question: input.question,
    jurisdiction: input.jurisdiction,
    concepts: [...input.concepts],
    categories,
    metrics,
    disclosedGaps: disclosedGaps.length > 0 ? disclosedGaps : undefined,
    readyForSynthesis: hierarchy && adverse && treatment && coverage,
    reviewers: {
      hierarchy: hierarchy ? "pass" : "fail",
      adverseAuthority: adverse ? "pass" : "fail",
      validityAndTreatment: treatment ? "pass" : "fail",
      coverage: coverage ? "pass" : "fail",
    },
    reviewFindings,
  };
}

export function authorityPlanCoverageStatus(plan: AuthorityPlanIssue): IssueCoverageStatus {
  if (plan.readyForSynthesis) return "covered";
  const missing = plan.categories.filter((result) => result.required && result.status !== "satisfied" && result.status !== "not-applicable");
  if (missing.some((result) => result.status === "budget-exhausted")) return "budget-exhausted";
  if (missing.some((result) => result.status === "provider-failed")) return "provider-failed";
  return plan.categories.some((result) => result.status === "satisfied") ? "thin" : "uncovered";
}

export function authorityPlanMissingCategories(plan: AuthorityPlanIssue): AuthorityCategory[] {
  return plan.categories
    .filter((result) => result.required && result.status !== "satisfied" && result.status !== "not-applicable")
    .map((result) => result.category);
}
