import { assessAdviceReadiness, type AdviceGateInput } from "../../src/advice-readiness";
import { group, heading, invariant, invariantTrue } from "./harness";

function ready(overrides: Partial<AdviceGateInput> = {}): AdviceGateInput {
  return {
    capability: "supervised-advice",
    jurisdiction: "us-tx",
    practiceCell: "civil-litigation",
    riskTier: "high",
    conflictStatus: "cleared",
    loadBearingPropositions: [{ id: "p1", state: "verified" }],
    materialDeadlines: [{ id: "d1", state: "verified" }],
    criticalMissingFacts: [],
    materialProviderFailures: [],
    receipt: { complete: true, limitations: [] },
    reviewer: {
      active: true,
      credentialStatus: "verified",
      jurisdictions: ["us-tx"],
      practiceCells: ["civil-litigation"],
      maxRiskTier: "high",
    },
    ...overrides,
  };
}

export async function run(): Promise<void> {
  heading("Supervised advice — fail-closed release gate");
  group("load-bearing preconditions");
  invariantTrue("a completely satisfied supervised-advice gate may proceed", assessAdviceReadiness(ready()).allowed);
  invariant("research-only workspaces cannot release advice", assessAdviceReadiness(ready({ capability: "research-only" })).allowed, false);
  invariant("passage-supported is not verified", assessAdviceReadiness(ready({ loadBearingPropositions: [{ id: "p1", state: "passage-supported" }] })).allowed, false);
  invariant("an empty proposition set cannot vacuously pass", assessAdviceReadiness(ready({ loadBearingPropositions: [] })).allowed, false);
  invariant("pending conflicts block advice", assessAdviceReadiness(ready({ conflictStatus: "pending" })).allowed, false);
  invariant("an uncomputable material deadline blocks advice", assessAdviceReadiness(ready({ materialDeadlines: [{ id: "appeal", state: "uncomputable" }] })).allowed, false);
  invariant("unknown deadlines never read as no deadline", assessAdviceReadiness(ready({ materialDeadlines: [{ id: "limitations", state: "unknown" }] })).allowed, false);
  invariant("critical missing facts block advice", assessAdviceReadiness(ready({ criticalMissingFacts: ["date of service"] })).allowed, false);
  invariant("material provider failure blocks advice", assessAdviceReadiness(ready({ materialProviderFailures: ["CourtListener"] })).allowed, false);
  invariant("an incomplete receipt blocks advice", assessAdviceReadiness(ready({ receipt: { complete: false, limitations: [] } })).allowed, false);
  invariant("a reviewer from another jurisdiction cannot approve", assessAdviceReadiness(ready({ reviewer: { ...ready().reviewer!, jurisdictions: ["us-ca"] } })).allowed, false);
  invariant("a reviewer from another practice cell cannot approve", assessAdviceReadiness(ready({ reviewer: { ...ready().reviewer!, practiceCells: ["commercial"] } })).allowed, false);
  invariant("a high-risk reviewer cannot approve a critical-risk matter", assessAdviceReadiness(ready({ riskTier: "critical" })).allowed, false);
  invariant("expired credentials cannot approve", assessAdviceReadiness(ready({ reviewer: { ...ready().reviewer!, credentialStatus: "expired" } })).allowed, false);
}
