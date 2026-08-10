import type { Finding, IssueCoverage, PropositionCheck, PropositionCoverage, PropositionKind } from "./types";

const REQUIRED: PropositionKind[] = ["governing-rule", "application"];

/**
 * Structural completeness only. This function deliberately cannot emit
 * `verified`: labels supplied by the drafting model are routing metadata, not
 * proof that the cited passages entail the proposition.
 */
export function assessPropositionCoverage(
  findings: readonly Finding[],
  issues: readonly IssueCoverage[],
): PropositionCoverage[] {
  return issues.map((issue) => {
    const present = [...new Set(
      findings
        .filter((finding) => finding.issueId === issue.issueId && finding.propositionKind)
        .map((finding) => finding.propositionKind!),
    )];
    const missing = REQUIRED.filter((kind) => !present.includes(kind));
    return {
      issueId: issue.issueId,
      required: [...REQUIRED],
      present,
      missing,
      state: missing.length === 0 && issue.status === "covered" ? "provisional" : "incomplete",
    };
  });
}

/** Promote only requirements with independently supported surviving findings. */
export function applyPropositionVerification(
  structural: readonly PropositionCoverage[],
  findings: readonly Finding[],
  checks: readonly PropositionCheck[],
  ran: boolean,
): PropositionCoverage[] {
  const supported = new Set(checks.filter((check) => check.supported).map((check) => check.index));
  return structural.map((coverage) => {
    if (!ran || coverage.state !== "provisional") return { ...coverage };
    const verifiedKinds = new Set(
      findings
        .map((finding, index) => ({ finding, index }))
        .filter(({ finding, index }) => finding.issueId === coverage.issueId && supported.has(index))
        .map(({ finding }) => finding.propositionKind)
        .filter((kind): kind is PropositionKind => Boolean(kind)),
    );
    const everyRequiredVerified = coverage.required.every((kind) => verifiedKinds.has(kind));
    // Passage entailment is necessary, but currency, negative treatment and
    // adverse-authority completeness are separate gates. Do not call this
    // `verified` until those independent checks also pass.
    return { ...coverage, state: everyRequiredVerified ? "passage-supported" : "incomplete" };
  });
}
