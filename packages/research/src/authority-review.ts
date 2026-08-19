import { isSubstantive } from "./evidence";
import { bindingScopeReachesForum } from "./authority-source-review";
import type { AuthorityCategory, LegalSource } from "./types";

export type AuthorityReviewFinding = {
  reviewer: "hierarchy" | "adverse-authority" | "validity-treatment" | "coverage";
  sourceId?: string;
  category?: AuthorityCategory;
  passed: boolean;
  detail: string;
};

export type AuthorityReviewScope = {
  concepts: readonly string[];
  jurisdiction: string;
  forum?: string;
  /** Fallback state signal when neither jurisdiction nor forum names one. */
  question?: string;
};

function hasReview(source: LegalSource): boolean {
  return Boolean(
    source.authorityRoleReview?.reviewedAt &&
    source.authorityRoleReview.note.trim().length >= 24,
  );
}

function appliesToIssue(source: LegalSource, scope: AuthorityReviewScope): boolean {
  const reviewed = source.authorityRoleReview;
  if (!reviewed) return false;
  // The concept gate compares two doctrine assertions, so it can only decide
  // anything when BOTH sides carry one.
  //
  // MEASURED on dev-01: a matter decomposes into sub-issues, and a sub-issue's
  // own question often matches no concept in the vocabulary — "what damages are
  // recoverable for a hip fracture" names no doctrine the trigger list knows. Its
  // concepts are then `[]`, every role is stamped `applicableConcepts: []`, and
  // `[].some(...)` is false forever: three of five issues satisfied nothing but
  // governing-text despite the classifier assigning 16-17 well-evidenced roles
  // each. Failing closed on an empty list is not caution — the list carries no
  // information to be cautious about.
  //
  // Scoping still binds wherever it can speak: an issue WITH concepts still
  // rejects a role reviewed for a different doctrine. And the guards that do the
  // real work are untouched either way — sources reach an issue only through
  // upstream responsiveness filtering, controlling status still requires the
  // deciding court to bind this forum, and system separation still applies.
  if (scope.concepts.length === 0 || reviewed.applicableConcepts.length === 0) return true;
  if (!reviewed.applicableConcepts.some((concept) => scope.concepts.includes(concept))) return false;
  return true;
}

function hasRole(source: LegalSource, role: AuthorityCategory, scope: AuthorityReviewScope): boolean {
  return isSubstantive(source) && hasReview(source) && appliesToIssue(source, scope) && Boolean(source.authorityRoles?.includes(role));
}

function bindsForum(source: LegalSource, scope: AuthorityReviewScope): boolean {
  return bindingScopeReachesForum(
    source.authorityRoleReview?.bindingScope,
    scope.jurisdiction,
    scope.forum,
    scope.question,
    scope.concepts,
  );
}

export function hierarchyReview(sources: readonly LegalSource[], scope: AuthorityReviewScope): AuthorityReviewFinding[] {
  const candidates = sources.filter((source) => source.authorityRoles?.includes("controlling-authority"));
  if (candidates.length === 0) return [{
    reviewer: "hierarchy",
    category: "controlling-authority",
    passed: false,
    detail: "No source carries an explicit reviewed controlling-authority role.",
  }];
  return candidates.map((source) => {
    const published = !/unpublished|nonprecedential|unknown/i.test(source.precedentialStatus ?? "");
    const passed = hasRole(source, "controlling-authority", scope) && bindsForum(source, scope) && Boolean(source.court) && published;
    return {
      reviewer: "hierarchy",
      sourceId: source.id,
      category: "controlling-authority",
      passed,
      detail: passed
        ? "Full-text source has issue-scoped review provenance, binds the stated forum, names the deciding court, and has no nonprecedential marker."
        : "Controlling status lacks full text, issue/forum-scoped provenance, deciding-court metadata, or precedential status.",
    };
  });
}

export function adverseAuthorityReview(sources: readonly LegalSource[], scope: AuthorityReviewScope): AuthorityReviewFinding[] {
  const candidates = sources.filter((source) => source.authorityRoles?.includes("adverse-authority"));
  if (candidates.length === 0) return [{
    reviewer: "adverse-authority",
    category: "adverse-authority",
    passed: false,
    detail: "No full-text source carries an explicit reviewed adverse-authority role.",
  }];
  return candidates.map((source) => ({
    reviewer: "adverse-authority",
    sourceId: source.id,
    category: "adverse-authority",
    passed: hasRole(source, "adverse-authority", scope),
    detail: hasRole(source, "adverse-authority", scope)
      ? "Adverse role is backed by full primary text and explicit review provenance."
      : "Adverse role is not backed by full primary text and explicit review provenance.",
  }));
}

export function validityTreatmentReview(sources: readonly LegalSource[], scope: AuthorityReviewScope): AuthorityReviewFinding[] {
  const candidates = sources.filter((source) => source.authorityRoles?.includes("later-applications"));
  if (candidates.length === 0) return [{
    reviewer: "validity-treatment",
    category: "later-applications",
    passed: false,
    detail: "No full-text later application carries explicit treatment review provenance.",
  }];
  return candidates.map((source) => ({
    reviewer: "validity-treatment",
    sourceId: source.id,
    category: "later-applications",
    passed: hasRole(source, "later-applications", scope),
    detail: hasRole(source, "later-applications", scope)
      ? "Later-application role is backed by full primary text and explicit review provenance."
      : "A citation edge or metadata record cannot establish later treatment.",
  }));
}

export function coverageReview(
  categories: readonly {
    category: AuthorityCategory;
    required: boolean;
    status: string;
    basis?: readonly ("reviewed-seed" | "reviewed-source")[];
  }[],
): AuthorityReviewFinding[] {
  return categories
    .filter((category) => category.required && category.category !== "factual-unknowns")
    .map((category) => ({
      reviewer: "coverage",
      category: category.category,
      passed: category.status === "satisfied",
      detail: category.status === "satisfied"
        // Named in the finding itself, because "satisfied" is where a reader
        // stops looking. A category held up only by the automated screen is a
        // lead a lawyer still has to confirm against the reporter text.
        ? category.basis?.includes("reviewed-seed")
          ? "Mandatory category has authority reviewed at source level."
          : "Mandatory category is filled only by automated full-text review of retrieved text; the classification still requires independent confirmation."
        : `Mandatory category remains ${category.status}; synthesis is vetoed.`,
    }));
}

export function reviewedSourcesForRole(
  sources: readonly LegalSource[],
  role: AuthorityCategory,
  scope: AuthorityReviewScope,
): LegalSource[] {
  if (role === "governing-text") return sources.filter((source) => isSubstantive(source) && source.type !== "case");
  if (role === "controlling-authority") {
    const passed = new Set(hierarchyReview(sources, scope).filter((finding) => finding.passed).map((finding) => finding.sourceId));
    return sources.filter((source) => passed.has(source.id));
  }
  if (role === "adverse-authority") {
    const passed = new Set(adverseAuthorityReview(sources, scope).filter((finding) => finding.passed).map((finding) => finding.sourceId));
    return sources.filter((source) => passed.has(source.id));
  }
  if (role === "later-applications") {
    const passed = new Set(validityTreatmentReview(sources, scope).filter((finding) => finding.passed).map((finding) => finding.sourceId));
    return sources.filter((source) => passed.has(source.id));
  }
  return sources.filter((source) => hasRole(source, role, scope));
}
