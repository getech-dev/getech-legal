import { authorityPlanCoverageStatus, authorityPlanMissingCategories, buildAuthorityPlanIssue } from "../../src/authority-plan";
import type { LegalSource } from "../../src/types";
import { group, invariant, invariantTrue } from "./harness";

const source = (overrides: Partial<LegalSource>): LegalSource => ({
  id: "source",
  provider: "courtlistener",
  jurisdiction: "us",
  type: "case",
  title: "Published appellate decision",
  citation: "1 F.4th 1",
  court: "United States Court of Appeals",
  url: "https://example.invalid/opinion",
  excerpt: "The court states the governing burden, rejects the contrary defence, and orders relief. The opinion explains the elements, proof standard, available remedy, procedural posture, and limits on relief in sufficient primary text for a lawyer to inspect and verify independently.",
  textCompleteness: "full",
  precedentialStatus: "published",
  authorityRoleReview: {
    basis: "reviewed-source",
    reviewedAt: "2026-08-16",
    note: "Full primary text and role classification independently reviewed for this deterministic fixture.",
    applicableConcepts: ["fixture-doctrine"],
    bindingScope: ["texas"],
  },
  ...overrides,
});

// A CourtListener source needs more than 700 characters to count as evidence
// grade; the shared fixture excerpt is deliberately shorter than that.
const FULL_OPINION = "The court states the governing burden and the standard the tribunal applies. "
  .repeat(12);

export async function run(): Promise<void> {
  group("authority-plan-v1 category and reviewer gate");
  const plan = buildAuthorityPlanIssue({
    issueId: "i1",
    question: "What standard, burdens, defences and remedies govern?",
    jurisdiction: "Texas",
    forum: "Texas Supreme Court",
    concepts: ["fixture-doctrine"],
    providerDegraded: false,
    sources: [
      source({
        id: "case-1",
        authorityRoles: ["controlling-authority", "adverse-authority", "burden-standard", "procedure-remedy"],
      }),
      source({
        id: "text-1",
        provider: "openuslaw",
        type: "statute",
        title: "Texas Code section",
        excerpt: "This section states the governing standard, allocation of the burden of proof, available defence, procedural conditions, damages, injunctive relief, limitations, and exceptions in operative primary text retained for independent lawyer verification.",
      }),
    ],
  });
  invariant("plan schema is versioned", plan.version, "authority-plan-v1");
  invariant("all mandatory categories are observable", plan.categories.length, 7);
  invariantTrue("category queries retain issue and forum context", plan.categories
    .filter((category) => category.queries.length > 0)
    .every((category) => category.queries.every((query) => query.includes("Texas"))));
  invariant("a missing later-treatment category vetoes synthesis", plan.readyForSynthesis, false);
  invariantTrue("the veto names the missing category", authorityPlanMissingCategories(plan).includes("later-applications"));
  invariant("partial category coverage cannot become green from source count", authorityPlanCoverageStatus(plan), "thin");

  const degraded = buildAuthorityPlanIssue({
    issueId: "i2",
    question: "What law governs?",
    jurisdiction: "Florida",
    concepts: ["fixture-doctrine"],
    providerDegraded: true,
    sources: [],
  });
  invariantTrue("provider failure is distinct from no-authority conclusion", degraded.categories
    .filter((category) => category.category !== "factual-unknowns")
    .every((category) => category.status === "provider-failed"));
  invariant("provider failure remains a hard synthesis veto", authorityPlanCoverageStatus(degraded), "provider-failed");

  const unreviewed = buildAuthorityPlanIssue({
    issueId: "i3",
    question: "What later and adverse authority controls?",
    jurisdiction: "United States",
    concepts: ["fixture-doctrine"],
    providerDegraded: false,
    sources: [source({
      id: "graph-only",
      retrievalMode: "citation-graph",
      authorityRoles: ["controlling-authority", "later-applications", "adverse-authority"],
      authorityRoleReview: undefined,
    })],
  });
  invariantTrue("a graph edge cannot self-assign hierarchy or treatment roles", [
    "controlling-authority",
    "later-applications",
    "adverse-authority",
  ].every((category) => authorityPlanMissingCategories(unreviewed).includes(category as never)));
  invariantTrue("role-separated reviewer failures are observable", unreviewed.reviewFindings?.some((finding) =>
    finding.reviewer === "validity-treatment" && !finding.passed) ?? false);

  const unpublished = buildAuthorityPlanIssue({
    issueId: "i4",
    question: "What controls?",
    jurisdiction: "United States",
    concepts: ["fixture-doctrine"],
    providerDegraded: false,
    sources: [source({
      id: "unpublished",
      authorityRoles: ["controlling-authority"],
      precedentialStatus: "unpublished",
    })],
  });
  invariantTrue("an unpublished opinion cannot satisfy controlling hierarchy", authorityPlanMissingCategories(unpublished)
    .includes("controlling-authority"));

  const wrongDoctrine = buildAuthorityPlanIssue({
    issueId: "i5",
    question: "Can an unrelated reviewed case fill this issue?",
    jurisdiction: "Texas",
    forum: "Texas Supreme Court",
    concepts: ["different-doctrine"],
    providerDegraded: false,
    sources: [source({ authorityRoles: ["controlling-authority", "adverse-authority", "later-applications"] })],
  });
  invariantTrue("reviewed roles cannot leak across doctrines", authorityPlanMissingCategories(wrongDoctrine)
    .includes("controlling-authority"));

  const wrongForum = buildAuthorityPlanIssue({
    issueId: "i6",
    question: "Does a state decision bind another state?",
    jurisdiction: "Florida",
    forum: "Florida Supreme Court",
    concepts: ["fixture-doctrine"],
    providerDegraded: false,
    sources: [source({ authorityRoles: ["controlling-authority"] })],
  });
  invariantTrue("reviewed controlling roles cannot leak across forums", authorityPlanMissingCategories(wrongForum)
    .includes("controlling-authority"));

  group("adverse authority and remedy may proceed as a DISCLOSED gap");
  // Measured: dev-13, dev-23 and dev-26 each blocked here and each had passed
  // before the gate existed. A relevance search on a settled doctrine returns
  // the leading authorities; a case where the claim lost is not what surfaces.
  const searchedAndEmpty = buildAuthorityPlanIssue({
    issueId: "i7",
    question: "What governs, and what remedy follows?",
    jurisdiction: "Texas",
    forum: "Texas Supreme Court",
    concepts: ["fixture-doctrine"],
    providerDegraded: false,
    sources: [
      source({ id: "c1", excerpt: FULL_OPINION, authorityRoles: ["controlling-authority", "later-applications", "burden-standard"] }),
      source({ id: "t1", provider: "openuslaw", type: "statute", title: "Texas Code section",
        excerpt: "This section states the governing standard and the operative conditions in primary text retained for independent lawyer verification." }),
    ],
  });
  invariantTrue("a searched-and-empty adverse category no longer vetoes the memo",
    searchedAndEmpty.readyForSynthesis);
  invariantTrue("…and the gap is recorded so the memo must disclose it",
    (searchedAndEmpty.disclosedGaps ?? []).includes("adverse-authority"));
  invariant("the gap is counted, not hidden in a satisfied tally",
    searchedAndEmpty.metrics?.categoriesDisclosed, 2);

  // The distinction the whole change rests on. "We looked and found none" may
  // proceed; "we could not look" may not, and never could.
  const providerDown = buildAuthorityPlanIssue({
    issueId: "i8",
    question: "What governs, and what remedy follows?",
    jurisdiction: "Texas",
    forum: "Texas Supreme Court",
    concepts: ["fixture-doctrine"],
    providerDegraded: true,
    sources: [
      source({ id: "c2", excerpt: FULL_OPINION, authorityRoles: ["controlling-authority", "later-applications", "burden-standard"] }),
      source({ id: "t2", provider: "openuslaw", type: "statute", title: "Texas Code section",
        excerpt: "This section states the governing standard and the operative conditions in primary text retained for independent lawyer verification." }),
    ],
  });
  invariant("a provider failure still vetoes and is never disclosed away",
    providerDown.readyForSynthesis, false);
  invariant("…and records no disclosed gap, because nothing was established",
    providerDown.disclosedGaps, undefined);

  // Foundation categories are untouched by this change.
  const noControlling = buildAuthorityPlanIssue({
    issueId: "i9",
    question: "What controls?",
    jurisdiction: "Texas",
    forum: "Texas Supreme Court",
    concepts: ["fixture-doctrine"],
    providerDegraded: false,
    sources: [source({ id: "c3", excerpt: FULL_OPINION, authorityRoles: ["adverse-authority", "procedure-remedy"] })],
  });
  invariant("missing controlling authority is still a hard veto",
    noControlling.readyForSynthesis, false);
}