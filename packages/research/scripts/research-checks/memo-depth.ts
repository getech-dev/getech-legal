import { memoDepthFor } from "../../src/memo-depth";
import { enforceMemoDepth } from "../../src/engine";
import type { IssueCoverage } from "../../src/types";
import { group, invariant } from "./harness";

const issue = (id: string): IssueCoverage => ({
  issueId: id,
  question: `Issue ${id}`,
  queries: [],
  sourceIds: [],
  usableSourceIds: [`source-${id}`],
  status: "covered",
});

export async function run(): Promise<void> {
  group("memo depth");
  const us = (id: string) => ({ id: `source-${id}`, jurisdiction: "us" as const });
  const uk = (id: string) => ({ id: `source-${id}`, jurisdiction: "uk" as const });
  invariant("a narrow question has a five-paragraph ceiling", memoDepthFor([issue("one")], [us("one")]).maxParagraphs, 5);
  invariant("multiple covered issues expand the ceiling", memoDepthFor([issue("one"), issue("two")], [us("one"), us("two")]).maxParagraphs, 8);
  invariant("four independently covered issues receive the deep ceiling", memoDepthFor([issue("one"), issue("two"), issue("three"), issue("four")], [us("one"), us("two"), us("three"), us("four")]).maxParagraphs, 12);
  const shared = ["one", "two", "three", "four"].map((id) => ({ ...issue(id), usableSourceIds: ["source-shared"] }));
  invariant("four issues sharing one source cannot receive the deep ceiling", memoDepthFor(shared, [{ id: "source-shared", jurisdiction: "us" }]).tier, "standard");
  invariant("a single issue with two jurisdiction buckets does not inflate depth", memoDepthFor([issue("one")], [us("one"), uk("other")]).tier, "focused");
  invariant("an incidental second-system source does not inflate a three-issue domestic matter", memoDepthFor([issue("one"), issue("two"), issue("three")], [us("one"), uk("one"), uk("two"), uk("three")]).tier, "standard");
  invariant("cross-system authority alone cannot elevate three covered issues", memoDepthFor([issue("one"), issue("two"), issue("three")], [us("one"), uk("one"), us("two"), uk("two"), uk("three")]).tier, "standard");
  const thin = { ...issue("thin"), status: "thin" as const };
  invariant("thin issues do not increase the depth ceiling", memoDepthFor([issue("one"), thin, issue("two"), thin], [us("one"), us("two")]).tier, "standard");
  invariant("thin retained evidence remains available for focused analysis", memoDepthFor([thin], [us("thin")]).evidencedIssueCount, 1);
  const stale = { ...issue("stale"), usableSourceIds: ["dropped-source"] };
  invariant("a missing retained source cannot increase depth", memoDepthFor([issue("one"), issue("two"), stale], [us("one"), us("two")]).coveredIssueCount, 2);
  const zeroEvidence = memoDepthFor([], []);
  invariant("no retained evidence permits no substantive memo paragraphs", zeroEvidence.maxParagraphs, 0);
  invariant("a zero-evidence model paragraph is withheld", enforceMemoDepth({ title: "Test", paragraphs: [[]] }, zeroEvidence).exceeded, true);
  const focused = memoDepthFor([issue("one")], [us("one")]);
  invariant("an over-ceiling model memo is withheld instead of truncated", enforceMemoDepth({ title: "Test", paragraphs: Array.from({ length: 6 }, () => []) }, focused).exceeded, true);
  invariant("a missing memo is not misreported as an over-ceiling memo", enforceMemoDepth(undefined, focused).exceeded, false);
  let invalidCeilingRejected = false;
  try { enforceMemoDepth({ title: "Test", paragraphs: [] }, { ...focused, maxParagraphs: Number.NaN }); } catch { invalidCeilingRejected = true; }
  invariant("an invalid memo-depth ceiling fails closed", invalidCeilingRejected, true);
}

if (process.argv[1]?.endsWith("memo-depth.ts")) {
  void run();
}
