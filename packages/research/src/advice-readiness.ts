export const LEGAL_CAPABILITIES = ["research-only", "assistance", "supervised-advice"] as const;
export type LegalCapability = (typeof LEGAL_CAPABILITIES)[number];

export const ADVICE_STATES = [
  "draft",
  "research-blocked",
  "conflict-blocked",
  "fact-review",
  "legal-review",
  "changes-requested",
  "approved",
  "deliverable",
  "delivered",
  "corrected",
  "superseded",
] as const;
export type AdviceState = (typeof ADVICE_STATES)[number];

export type AdviceGateInput = {
  capability: LegalCapability;
  jurisdiction: string;
  practiceCell: string;
  riskTier: "standard" | "high" | "critical";
  conflictStatus: "not-run" | "pending" | "cleared" | "blocked" | "waived";
  loadBearingPropositions: Array<{ id: string; state: "incomplete" | "provisional" | "passage-supported" | "verified" }>;
  materialDeadlines: Array<{ id: string; state: "computed-pending-review" | "verified" | "conflicting-rules" | "uncomputable" | "unknown" }>;
  criticalMissingFacts: string[];
  materialProviderFailures: string[];
  receipt: { complete: boolean; limitations: string[] } | null;
  reviewer: {
    active: boolean;
    credentialStatus: "verified" | "pending" | "expired" | "suspended" | "unknown";
    jurisdictions: string[];
    practiceCells: string[];
    maxRiskTier: "standard" | "high" | "critical";
  } | null;
};

export type AdviceGateResult = {
  allowed: boolean;
  blockers: Array<{
    code:
      | "capability"
      | "conflicts"
      | "propositions"
      | "deadlines"
      | "facts"
      | "providers"
      | "receipt"
      | "reviewer";
    detail: string;
  }>;
};

const RISK = { standard: 1, high: 2, critical: 3 } as const;

/**
 * Pure fail-closed gate used by APIs and tests. UI state is never authority to
 * release advice; every deliver/export transition must call this server-side.
 */
export function assessAdviceReadiness(input: AdviceGateInput): AdviceGateResult {
  const blockers: AdviceGateResult["blockers"] = [];
  const block = (code: AdviceGateResult["blockers"][number]["code"], detail: string) => blockers.push({ code, detail });

  if (input.capability !== "supervised-advice") {
    block("capability", "This workspace is not enabled for supervised legal advice.");
  }
  if (!(["cleared", "waived"] as const).includes(input.conflictStatus as "cleared" | "waived")) {
    block("conflicts", "The matter does not have an active conflicts clearance or authorized waiver.");
  }
  if (
    input.loadBearingPropositions.length === 0 ||
    input.loadBearingPropositions.some((proposition) => proposition.state !== "verified")
  ) {
    block("propositions", "Every load-bearing proposition must independently reach verified state.");
  }
  const deadlineBlocks = input.materialDeadlines.filter((deadline) => deadline.state !== "verified");
  if (deadlineBlocks.length > 0) {
    block("deadlines", `Material deadlines are not verified: ${deadlineBlocks.map((deadline) => deadline.id).join(", ")}.`);
  }
  if (input.criticalMissingFacts.length > 0) {
    block("facts", "Critical missing facts must be resolved or the advice must be narrowed so they are not load-bearing.");
  }
  if (input.materialProviderFailures.length > 0) {
    block("providers", "Material authority providers did not answer cleanly.");
  }
  if (!input.receipt?.complete) {
    block("receipt", "A complete durable research and verification receipt is required.");
  }

  const reviewer = input.reviewer;
  if (
    !reviewer ||
    !reviewer.active ||
    reviewer.credentialStatus !== "verified" ||
    !reviewer.jurisdictions.includes(input.jurisdiction) ||
    !reviewer.practiceCells.includes(input.practiceCell) ||
    RISK[reviewer.maxRiskTier] < RISK[input.riskTier]
  ) {
    block("reviewer", "The reviewer lacks an active credential and entitlement for this jurisdiction, practice cell, and risk tier.");
  }

  return { allowed: blockers.length === 0, blockers };
}
