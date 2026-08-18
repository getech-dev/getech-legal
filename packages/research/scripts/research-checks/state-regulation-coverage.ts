// State-regulation coverage disclosure: fire on a real gap, stay silent otherwise.
//
// The danger this guards is specific — a regulation question about an uningested
// state returns nothing, and nothing reads like "no such rule exists". So the
// weight is on: it must fire for Montana (absent) and NOT for a statute-only
// matter or a covered state.

import { stateRegulationGap, stateCodeFromForum, STATES_WITH_LOADED_REGULATIONS } from "../../src/state-regulation-coverage";
import { group, invariant, invariantTrue } from "./harness";

export async function run(): Promise<void> {
  group("state regulation coverage is disclosed only on a real gap");

  const montana = stateRegulationGap(
    "Montana district courts",
    "Research the administrative rule requirements and contested-case procedure for an outfitter licence suspension.",
  );
  invariantTrue("an uningested state's regulation gap is disclosed", Boolean(montana));
  invariantTrue("…and the disclosure refuses the absence-of-law reading",
    (montana?.disclosure ?? "").includes("not evidence that the rules do not exist"));

  // Minnesota's regulations ARE loaded, so there is nothing to disclose.
  invariant("a covered state raises no gap",
    stateRegulationGap("Minnesota district courts", "administrative rule contested case licence suspension"),
    null);

  // A statute-only matter needs no regulations, so silence is correct even for
  // an uningested state.
  invariant("a non-administrative question raises no gap",
    stateRegulationGap("Montana district courts", "What is the statute of limitations for breach of a written contract?"),
    null);

  invariant("a matter with no forum raises no gap",
    stateRegulationGap(undefined, "administrative rule licence revocation"),
    null);

  invariant("the forum state is read from its name", stateCodeFromForum("Montana district courts"), "mt");
  invariantTrue("the covered set is the measured twelve, not the stale one",
    STATES_WITH_LOADED_REGULATIONS.length === 12 && !STATES_WITH_LOADED_REGULATIONS.includes("mt"));
}
