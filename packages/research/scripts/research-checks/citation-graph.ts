import {
  expandCitationGraph,
  resetCitationGraphTextCache,
} from "../../src/citation-graph";
import { citationGraphSeeds } from "../../src/engine";
import type { LegalSource } from "../../src/types";
import { group, invariant, invariantTrue } from "./harness";

const opinion = (id: string, documentId: string, excerpt = "x".repeat(900)): LegalSource => ({
  id,
  provider: "courtlistener",
  jurisdiction: "us",
  type: "case",
  title: `Opinion ${id}`,
  citation: `${id} F.4th 1`,
  url: `https://www.courtlistener.com/opinion/${id}/`,
  excerpt,
  providerClusterId: id.replace(/\D/g, "") || "1",
  providerDocumentId: documentId,
  textCompleteness: excerpt ? "full" : "metadata-only",
});

export async function run(): Promise<void> {
  group("Citation graph — bounded, deduplicated, and on the shared egress adapters");
  resetCitationGraphTextCache();
  let citedCalls = 0;
  let citingCalls = 0;
  let textCalls = 0;
  const adapters = {
    cited: async () => {
      citedCalls += 1;
      return [opinion("cl-2", "22", ""), opinion("cl-duplicate", "99", "")];
    },
    citing: async () => {
      citingCalls += 1;
      return [opinion("cl-3", "33", ""), opinion("cl-duplicate", "99", "")];
    },
    fullText: async () => {
      textCalls += 1;
      return "full opinion text ".repeat(60);
    },
  };
  const first = await expandCitationGraph([opinion("cl-1", "11")], {
    maxSeeds: 1,
    maxCitedPerSeed: 2,
    maxCitingPerSeed: 2,
    maxFullText: 2,
    maxCalls: 4,
  }, undefined, adapters);
  invariant("one cited query is issued", citedCalls, 1);
  invariant("one cited-by query is issued", citingCalls, 1);
  invariant("the total provider call budget is exact", first.receipt.calls, 4);
  invariant("duplicate graph nodes are counted and removed", first.receipt.deduplicated, 1);
  invariant("full-text expansion obeys its bound", first.receipt.fullTextResolved, 2);
  invariant("provider call exhaustion is an observable stop", first.receipt.stopReason, "complete");
  invariantTrue("graph edges preserve their direction", first.receipt.edges.some((edge) =>
    edge.relation === "cited-by" && edge.toSourceId === "cl-1"));

  const second = await expandCitationGraph([opinion("cl-1", "11")], {
    maxSeeds: 1,
    maxCitedPerSeed: 2,
    maxCitingPerSeed: 2,
    maxFullText: 2,
    maxCalls: 4,
  }, undefined, adapters);
  invariant("run-local text cache prevents repeated opinion calls", textCalls, 2);
  invariant("cache hits are visible", second.receipt.cacheHits, 2);
  invariant("cached text does not spend provider reservations", second.receipt.calls, 2);

  const failed = await expandCitationGraph([opinion("cl-1", "11")], {}, undefined, {
    cited: async () => { throw new Error("simulated graph failure"); },
    citing: async () => [],
    fullText: async () => "",
  });
  invariant("provider failure is distinct from an empty graph", failed.receipt.stopReason, "provider-failed");
  invariantTrue("failure detail is bounded", (failed.receipt.detail?.length ?? 0) <= 140);

  group("which opinions may open a citation graph");
  // Measured on the certification host: seeding only from pre-reviewed anchors
  // meant a doctrine with no hand-curated case could never retrieve a later
  // application, never satisfy the category, and was permanently gate-blocked.
  const seed = (over: Partial<LegalSource>): LegalSource => ({
    id: "s", provider: "courtlistener", jurisdiction: "us", type: "case",
    title: "A v. B", court: "Supreme Court of Texas", url: "https://example.invalid",
    excerpt: "The court states the governing rule and applies it to the record. ".repeat(20),
    textCompleteness: "full", ...over,
  });
  const reviewedAnchor = seed({
    id: "anchor", citedBy: 1,
    authorityRoles: ["controlling-authority"],
    authorityRoleReview: {
      basis: "reviewed-seed", reviewedAt: "2026-08-17",
      note: "Source-level reviewed anchor used as the preferred graph seed.",
      applicableConcepts: ["doctrine-a"],
    },
  });
  const leading = seed({ id: "leading", citedBy: 900 });
  const seldomCited = seed({ id: "seldom", citedBy: 2 });
  const snippet = seed({ id: "snippet", citedBy: 5000, excerpt: "short", textCompleteness: "snippet" });
  const federal = seed({ id: "federal", citedBy: 4000, court: "United States Court of Appeals for the Fifth Circuit" });

  const chosen = citationGraphSeeds([seldomCited, snippet, federal, leading, reviewedAnchor], ["us-state"]);
  invariant("a reviewed anchor is preferred over any retrieved opinion", chosen[0]?.id, "anchor");
  invariant("the most-cited retrieved opinion opens the graph next", chosen[1]?.id, "leading");
  invariantTrue("a search snippet can never open a graph",
    !chosen.some((source) => source.id === "snippet"));
  invariantTrue("an off-system opinion can never open a graph",
    !chosen.some((source) => source.id === "federal"));
  // The whole point of the change: with no reviewed anchor at all, a lane must
  // still be able to reach its later applications.
  invariant("a lane with no reviewed anchor can still open a graph",
    citationGraphSeeds([seldomCited, leading], ["us-state"])[0]?.id, "leading");
  invariant("an unconstrained matter is not narrowed by the system filter",
    citationGraphSeeds([federal], [])[0]?.id, "federal");
}
