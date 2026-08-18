import type { IssueCoverage, Jurisdiction } from "./types";

/**
 * A writing budget, not a promise of a particular page count. The model must
 * earn every paragraph from verified evidence; this merely stops a genuinely
 * multi-issue matter being compressed into the same shape as a narrow query.
 */
export type MemoDepth = {
  tier: "focused" | "standard" | "deep";
  /** A ceiling, never a requested minimum. */
  maxParagraphs: number;
  /** Issues with retained evidence, including thin evidence that remains analyzable. */
  evidencedIssueCount: number;
  coveredIssueCount: number;
  coveredJurisdictionCount: number;
  coveredJurisdictions: Jurisdiction[];
  retainedSourceCount: number;
  guidance: string;
};

export function memoDepthFor(
  coverage: readonly IssueCoverage[],
  sources: readonly { id: string; jurisdiction: Jurisdiction }[],
): MemoDepth {
  const sourcesById = new Map(sources.map((source) => [source.id, source]));
  const covered = coverage.filter((issue) =>
    issue.status === "covered" && issue.usableSourceIds.some((id) => sourcesById.has(id)),
  );
  const evidenced = coverage.filter((issue) =>
    (issue.status === "covered" || issue.status === "thin")
      && issue.usableSourceIds.some((id) => sourcesById.has(id)),
  );
  const retainedSourceIds = new Set(
    covered.flatMap((issue) => issue.usableSourceIds.filter((id) => sourcesById.has(id))),
  );
  const issueIdsByJurisdiction = new Map<Jurisdiction, Set<string>>();
  for (const issue of covered) {
    for (const sourceId of issue.usableSourceIds) {
      const source = sourcesById.get(sourceId);
      if (!source) continue;
      const issueIds = issueIdsByJurisdiction.get(source.jurisdiction) ?? new Set<string>();
      issueIds.add(issue.issueId);
      issueIdsByJurisdiction.set(source.jurisdiction, issueIds);
    }
  }
  const coveredJurisdictions = [...issueIdsByJurisdiction.keys()].sort();
  const coveredIssueCount = covered.length;
  const evidencedIssueCount = evidenced.length;
  const coveredJurisdictionCount = coveredJurisdictions.length;
  const retainedSourceCount = retainedSourceIds.size;
  // A provider failure or wholly unresponsive sweep earns no substantive
  // model-authored analysis.  The deterministic gap disclosure remains the
  // lawyer-facing answer, rather than a superficially polished zero-evidence
  // memo.
  if (evidencedIssueCount === 0) {
    return {
      tier: "focused",
      maxParagraphs: 0,
      evidencedIssueCount,
      coveredIssueCount,
      coveredJurisdictionCount,
      coveredJurisdictions,
      retainedSourceCount,
      guidance: "Do not produce substantive legal analysis: no issue has usable retained evidence. State only the specific research gaps and next retrieval steps.",
    };
  }
  // A cross-system authority may be central, persuasive, or merely incidental
  // to the same domestic issue. Without an independently reviewed primary-law
  // assignment per issue, it must never raise the writing ceiling: that would
  // make a comparative or ECHR source create pressure for extra prose.
  if (coveredIssueCount >= 4 && retainedSourceCount >= 4) {
    return {
      tier: "deep",
      maxParagraphs: 12,
      evidencedIssueCount,
      coveredIssueCount,
      coveredJurisdictionCount,
      coveredJurisdictions,
      retainedSourceCount,
      guidance: "This has several independently covered issues. Develop each covered issue where distinct evidence supports it: conclusion/rule, application, adverse position or qualification, and remedy or practical consequence where responsive. Uncovered and thin issues stay explicit gaps. Use fewer paragraphs whenever the evidence does not support a distinct analytical movement.",
    };
  }
  if (coveredIssueCount >= 2) {
    return {
      tier: "standard",
      maxParagraphs: 8,
      evidencedIssueCount,
      coveredIssueCount,
      coveredJurisdictionCount,
      coveredJurisdictions,
      retainedSourceCount,
      guidance: "Develop each covered issue rather than collapsing them into a headline conclusion, while combining closely related rules only where that preserves their distinct qualifications. Use fewer paragraphs whenever the evidence does not support a distinct analytical movement.",
    };
  }
  return {
    tier: "focused",
    maxParagraphs: 5,
    evidencedIssueCount,
    coveredIssueCount,
    coveredJurisdictionCount,
    coveredJurisdictions,
    retainedSourceCount,
    guidance: "Be decisive and useful, but include the governing rule, fact application, material qualification or adverse point, and qualified practical conclusion only when the evidence supports each of them. Thin evidence remains analyzable but must be described with its specific gap. Produce no legal analysis only when no issue has usable retained evidence.",
  };
}
