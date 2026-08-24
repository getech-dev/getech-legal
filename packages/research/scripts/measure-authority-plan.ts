// Retrieval-only measurement of the authority gate.
//
// Runs gatherEvidence and buildAuthorityPlanIssue for one or more scenarios and
// reports whether each issue's mandatory categories fill. No synthesis, so no
// memo is produced; the authority-role classifier does run, so this is not free.
//
// WHY THIS LIVES IN THE REPOSITORY. It began as a throwaway script, and the
// throwaway version lost the single distinction this whole programme is built
// on. The engine correctly marked categories `provider-failed` when
// CourtListener was exhausted, and the script printed them as "MISS" — the same
// glyph it used for a category that was genuinely searched and genuinely empty.
// Seven scenarios were then read as gate failures when they were nothing of the
// kind. A provider failure is not a finding, and a measurement tool that cannot
// hold that distinction is worse than no tool at all.
//
//   npx tsx scripts/measure-authority-plan.ts dev-02-ga-trucking-punitives …
//
// Exit codes: 0 all scenarios measured; 2 at least one measurement VOID.

import { readFileSync } from "node:fs";
import path from "node:path";
import { loadRepoEnv } from "../src/load-env";
loadRepoEnv();

import { gatherEvidence } from "../src/engine";
import { expandQuery } from "../src/expand";
import { authorityPlanMissingCategories, buildAuthorityPlanIssue } from "../src/authority-plan";
import { isSubstantive } from "../src/evidence";
import type { AuthorityCategoryStatus, Sweep } from "../src/types";

type Scenario = {
  id: string;
  instruction: string;
  forum?: string;
  governingSystems?: string[];
};

const MARK: Record<AuthorityCategoryStatus, string> = {
  satisfied: "OK  ",
  missing: "MISS",
  // Never the same glyph as `missing`. These two mean opposite things: one is a
  // finding about retrieval, the other is a finding about this system.
  "provider-failed": "PROV",
  "budget-exhausted": "BUDG",
  "not-applicable": "n/a ",
};

/**
 * Did a provider that this matter depends on fail to answer?
 *
 * `not_connected` is excluded deliberately: a permanently unconfigured optional
 * repository is a known limitation of the deployment, not an outage that
 * invalidates today's reading. An `error` or `partial` sweep is.
 */
function degradedSweeps(sweeps: readonly Sweep[]): Sweep[] {
  return sweeps.filter((sweep) => sweep.status === "error" || sweep.status === "partial");
}

async function measure(scenario: Scenario): Promise<boolean> {
  const started = Date.now();
  const { sources, sweeps, retrieval } = await gatherEvidence(
    scenario.instruction,
    ["us"],
    undefined,
    [],
    { governingSystems: scenario.governingSystems as never, forum: scenario.forum },
  );
  const degraded = degradedSweeps(sweeps);
  const plan = buildAuthorityPlanIssue({
    issueId: "whole-question",
    question: scenario.instruction,
    jurisdiction: (scenario.governingSystems ?? ["us-fed"]).join(", "),
    forum: scenario.forum,
    concepts: expandQuery(scenario.instruction, ["us"]).concepts,
    governingSystems: scenario.governingSystems as never,
    sources,
    providerDegraded: degraded.length > 0,
  });

  console.log(`\n=== ${scenario.id}   ${Math.round((Date.now() - started) / 1000)}s`);
  for (const sweep of sweeps.filter((s) => s.status !== "skipped")) {
    console.log(`  sweep ${sweep.provider}=${sweep.status} found=${sweep.found}${sweep.detail ? `  ${sweep.detail}` : ""}`);
  }
  console.log(`sources ${sources.length} (substantive ${sources.filter(isSubstantive).length})`);
  console.log(`metrics ${JSON.stringify(plan.metrics)}`);
  for (const category of plan.categories) {
    console.log(`  ${MARK[category.status]} ${category.category.padEnd(22)} n=${String(category.sourceIds.length).padStart(3)} basis=${(category.basis ?? []).join("/") || "-"}`);
  }
  for (const outcome of [...(retrieval.targeted ?? []), ...(retrieval.discoveredAuthorities ?? [])]) {
    if (!outcome.resolved) console.log(`  UNRESOLVED ${outcome.citation}${outcome.detail ? `  ${outcome.detail.slice(0, 80)}` : ""}`);
  }

  if (degraded.length > 0) {
    // The loud path. A degraded run tells you nothing about whether the gate
    // works, and its categories must never be tallied as failures.
    console.log(`\nMEASUREMENT VOID — ${degraded.map((s) => `${s.provider} ${s.status}`).join(", ")}`);
    console.log("A repository that did not answer cannot show whether a category is fillable.");
    console.log("Do not record this scenario as passing or failing. Re-measure when the provider recovers.");
    return false;
  }
  console.log(`readyForSynthesis: ${plan.readyForSynthesis}`);
  console.log(`missing: ${authorityPlanMissingCategories(plan).join(", ") || "(none)"}`);
  return true;
}

async function main(): Promise<void> {
  const ids = process.argv.slice(2);
  if (ids.length === 0) throw new Error("Usage: measure-authority-plan.ts <scenario-id> [...]");
  const setPath = path.join(__dirname, "..", "scenarios", "development.v1.json");
  const scenarios: Scenario[] = JSON.parse(readFileSync(setPath, "utf8")).scenarios;

  let voided = 0;
  for (const id of ids) {
    const scenario = scenarios.find((entry) => entry.id === id);
    if (!scenario) throw new Error(`Unknown scenario ${id}`);
    try {
      if (!(await measure(scenario))) voided += 1;
    } catch (error) {
      console.log(`\n=== ${id}\nMEASUREMENT VOID — ${error instanceof Error ? error.message : String(error)}`);
      voided += 1;
    }
  }
  if (voided > 0) {
    console.log(`\n${voided}/${ids.length} measurement(s) VOID. Those scenarios remain unmeasured, not failed.`);
    process.exitCode = 2;
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
