import {
  expandCitationGraph,
  resetCitationGraphTextCache,
} from "../../src/citation-graph";
import { citationGraphSeeds } from "../../src/engine";
import { appendCoverageDisclosures } from "../../src/coverage-disclosure";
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

  group("Authority found and not read is disclosed, never dropped");
  // Both ceilings used to `break` and leave the remaining candidates textless
  // and anonymous: still in `sources`, dropped downstream by isSubstantive,
  // never mentioned. The run had paid a call to identify a real authority and
  // then said nothing about it.
  resetCitationGraphTextCache();
  const many = ["cl-a", "cl-b", "cl-c", "cl-d"].map((id, i) => opinion(id, `${90 + i}`, ""));
  const fullTextCapped = await expandCitationGraph([opinion("cl-seed", "11")], {
    maxSeeds: 1, maxCitedPerSeed: 4, maxCitingPerSeed: 0, maxFullText: 1, maxCalls: 12,
  }, undefined, {
    cited: async () => many,
    citing: async () => [],
    fullText: async () => "full opinion text ".repeat(60),
  });
  invariant("the full-text cap still reads its allowance", fullTextCapped.receipt.fullTextResolved, 1);
  invariant("everything past that cap is recorded, not dropped", fullTextCapped.receipt.deferred.length, 3);
  invariantTrue("each deferred lead names the ceiling that stopped it",
    fullTextCapped.receipt.deferred.every((lead) => lead.reason === "full-text-budget"));
  invariantTrue("each deferred lead carries the provider's own citation",
    fullTextCapped.receipt.deferred.every((lead) => (lead.citation ?? "").length > 0));
  invariantTrue("each deferred lead names the authority that led to it",
    fullTextCapped.receipt.deferred.every((lead) => lead.viaSourceId === "cl-seed"));

  resetCitationGraphTextCache();
  const callCapped = await expandCitationGraph([opinion("cl-seed2", "12")], {
    maxSeeds: 1, maxCitedPerSeed: 4, maxCitingPerSeed: 0, maxFullText: 9, maxCalls: 3,
  }, undefined, {
    cited: async () => many,
    citing: async () => [],
    fullText: async () => "full opinion text ".repeat(60),
  });
  invariant("exhausting the call budget is still an observable stop", callCapped.receipt.stopReason, "call-budget");
  invariantTrue("and what it stopped is named", callCapped.receipt.deferred.length > 0 &&
    callCapped.receipt.deferred.every((lead) => lead.reason === "call-budget"));

  resetCitationGraphTextCache();
  const narrowed = await expandCitationGraph(
    [opinion("cl-1", "11"), opinion("cl-2", "12"), opinion("cl-3", "13")],
    { maxSeeds: 1, maxCitedPerSeed: 0, maxCitingPerSeed: 0, maxFullText: 0, maxCalls: 8 },
    undefined,
    { cited: async () => [], citing: async () => [], fullText: async () => "" },
  );
  invariant("seeds never expanded are counted", narrowed.receipt.seedsNotExpanded, 2);

  // A lead is a lead. It must never become authority: no source ids, so it
  // cannot be footnoted, cited, or fed to verification.
  const disclosed = appendCoverageDisclosures(
    { title: "T", paragraphs: [] },
    [], [], undefined, undefined,
    fullTextCapped.receipt,
  );
  const budgetLines = (disclosed?.paragraphs.flat() ?? [])
    .filter((proposition) => proposition.text.startsWith("Research budget limitation"));
  invariantTrue("the memo discloses the authority it could not read", budgetLines.length > 0);
  invariantTrue("a deferred lead is never given a source id",
    budgetLines.every((proposition) => proposition.sourceIds.length === 0));
  invariantTrue("a deferred lead is never presented as a finding",
    budgetLines.every((proposition) => proposition.propositionKind === "uncertainty"));
  invariantTrue("the disclosure names the leads it found",
    budgetLines.some((proposition) => proposition.text.includes("cl-b F.4th 1")));
  invariantTrue("…and says plainly that they are not authority",
    budgetLines.some((proposition) =>
      proposition.text.includes("leads, not authority") &&
      proposition.text.includes("nothing stated above rests on any of them")));
  // The wording has to survive a plan upgrade. "MVP" would become false the day
  // the account moves tier; the ceiling that actually ran out does not.
  invariantTrue("the disclosure names the real constraint, not a stage of the product",
    budgetLines.every((proposition) => !/MVP/i.test(proposition.text)) &&
      budgetLines.some((proposition) => proposition.text.includes("CourtListener call allowance")));
  invariantTrue("a run that read everything discloses no budget limitation",
    ((appendCoverageDisclosures({ title: "T", paragraphs: [] }, [], [], undefined, undefined, {
      ...fullTextCapped.receipt, deferred: [], seedsNotExpanded: 0,
    })?.paragraphs.flat()) ?? []).every((proposition) => !proposition.text.startsWith("Research budget limitation")));
}
