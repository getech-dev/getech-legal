import type { Jurisdiction, LegalSource, IssueCoverage } from "./types";
import { fetchNamedAuthorities, type ReviewedNamedAuthority, type TargetedResult } from "./targeted";
import { fetchOfficialDocument, officialSource, officialPublisher, reviewOfficialIdentity } from "./providers/official-us";
import { isSubstantive } from "./evidence";

export type OfficialFallbackReceipt = {
  attempted: number; accepted: number; failed: number; budget: number;
  reasons: Record<string, number>;
};
export type OfficialFallbackBudget = OfficialFallbackReceipt & { seen: Set<string> };
export function officialFallbackBudget(): OfficialFallbackBudget {
  return { attempted: 0, accepted: 0, failed: 0, budget: process.env.RESEARCH_OFFICIAL_FALLBACK === "off" ? 0 : 4, reasons: {}, seen: new Set() };
}
export function officialFallbackReceipt(budget: OfficialFallbackBudget): OfficialFallbackReceipt {
  const { seen: _seen, ...receipt } = budget;
  return { ...receipt, reasons: { ...receipt.reasons } };
}
const DEFAULT_ADAPTERS = { repository: fetchNamedAuthorities, document: fetchOfficialDocument, identity: reviewOfficialIdentity };

/** Existing repositories keep priority; only failed text retrieval uses a web URL. */
export async function fetchScoutAuthorities(
  leads: readonly ReviewedNamedAuthority[], jurisdictions: readonly Jurisdiction[],
  budget: OfficialFallbackBudget, signal?: AbortSignal, adapters = DEFAULT_ADAPTERS,
): Promise<TargetedResult> {
  const result = await adapters.repository(leads, jurisdictions, signal);
  if (!jurisdictions.includes("us") || signal?.aborted) return result;
  for (const lead of leads) {
    if (signal?.aborted) break;
    if (result.outcomes.some(outcome => outcome.citation === lead.citation && outcome.resolved)) continue;
    if (!lead.officialUrl || !officialPublisher(lead.officialUrl)) continue;
    const attemptKey = `${lead.officialUrl}\n${lead.citation.toLowerCase().trim()}`;
    if (budget.attempted >= budget.budget || budget.seen.has(attemptKey)) continue;
    // Reserve synchronously before any await. Shared across all passes in a run.
    budget.attempted++;
    budget.seen.add(attemptKey);
    let source: LegalSource | null = null;
    let reason = "identity-not-established";
    try {
      const document = await adapters.document(lead.officialUrl, signal);
      source = officialSource(lead.citation, document, await adapters.identity(lead.citation, document, signal));
      reason = "identity-not-established";
    } catch { reason = signal?.aborted ? "aborted" : "fetch-or-review-failed"; }
    if (!source || !isSubstantive(source)) {
      budget.failed++;
      budget.reasons[reason] = (budget.reasons[reason] ?? 0) + 1;
      continue;
    }
    budget.accepted++;
    result.sources.push(source);
    const outcome = result.outcomes.find(outcome => outcome.citation === lead.citation);
    if (outcome) { outcome.resolved = true; outcome.detail = "Official publisher text retrieved and identity checked"; }
    else result.outcomes.push({ citation: lead.citation, resolved: true });
  }
  return result;
}

/** One bounded second look at missing law, not at facts the client must provide. */
export function categoryGapQuestions(coverage: readonly IssueCoverage[]): string[] {
  if (process.env.RESEARCH_CATEGORY_RETRY === "off") return [];
  return coverage.flatMap(issue => {
    const missing = issue.authorityPlan?.categories.filter(category =>
      category.required && category.category !== "factual-unknowns" &&
      category.status !== "satisfied" && category.status !== "not-applicable") ?? [];
    return missing.length ? [`${issue.question}\nMissing legal evidence: ${missing.map(category => category.category).join(", ")}. Find these missing authorities, including material exceptions and contrary treatment.`] : [];
  }).slice(0, 3);
}
