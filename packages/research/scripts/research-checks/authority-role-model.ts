// The guard that makes model classification safe: the model proposes, and a
// deterministic check confirms every quotation is really in the retrieved text.
//
// These run offline. A classifier that cannot be tested without a live model is
// a classifier nobody can trust.

import { MODEL_ASSIGNABLE_ROLES, verifyProposedRoles } from "../../src/authority-role-model";
import { reviewSourceForIssue } from "../../src/authority-source-review";
import type { AuthorityCategory, LegalSource } from "../../src/types";
import { group, invariant, invariantTrue } from "./harness";

const PASSAGE = "Once the employee shows the protected disclosure was a contributing factor, "
  + "the employer must demonstrate by clear and convincing evidence that it would have taken "
  + "the same action for legitimate, independent reasons. ";

const source = (over: Partial<LegalSource> = {}): LegalSource => ({
  id: "s1",
  provider: "courtlistener",
  jurisdiction: "us",
  type: "case",
  title: "Example v. Example",
  court: "Supreme Court of California",
  url: "https://example.invalid",
  excerpt: PASSAGE.repeat(6),
  textCompleteness: "full",
  precedentialStatus: "Published",
  ...over,
});

export async function run(): Promise<void> {
  group("a model may not assign hierarchy");
  // Binding force turns on the deciding court and the forum, which are declared
  // metadata. A reader of prose has no business inferring it.
  invariantTrue("controlling-authority is not model-assignable",
    !MODEL_ASSIGNABLE_ROLES.includes("controlling-authority"));
  invariantTrue("governing-text is not model-assignable",
    !MODEL_ASSIGNABLE_ROLES.includes("governing-text"));

  group("every model-assigned role must quote the retrieved text verbatim");
  const real = "the employer must demonstrate by clear and convincing evidence that it would have taken the same action";
  invariant("a verbatim quotation is kept",
    verifyProposedRoles(source(), [{ role: "burden-standard", quote: real, reason: "states the employer burden" }]).length,
    1);
  // The whole point: a fabricated holding cannot enter the record.
  invariant("an invented quotation is discarded",
    verifyProposedRoles(source(), [{
      role: "adverse-authority",
      quote: "The court held that the employee could never prevail on these facts.",
      reason: "invented",
    }]).length,
    0);
  invariant("a paraphrase of real text is discarded",
    verifyProposedRoles(source(), [{
      role: "burden-standard",
      quote: "the employer has to show by clear and convincing proof it would have done the same",
      reason: "paraphrase, not a quotation",
    }]).length,
    0);
  invariantTrue("whitespace and case differences are tolerated",
    verifyProposedRoles(source(), [{
      role: "burden-standard",
      quote: "  THE EMPLOYER MUST   DEMONSTRATE BY CLEAR AND CONVINCING EVIDENCE that it would have taken the same action  ",
      reason: "same words, different spacing",
    }]).length === 1);
  // "We reverse" is in thousands of opinions and identifies none of them.
  invariant("a quotation too short to identify a passage is discarded",
    verifyProposedRoles(source(), [{ role: "procedure-remedy", quote: "the same action", reason: "too short" }]).length,
    0);
  invariant("a role outside the assignable set is discarded",
    verifyProposedRoles(source(), [{
      role: "controlling-authority" as AuthorityCategory,
      quote: real,
      reason: "hierarchy is not the model's to give",
    }]).length,
    0);
  invariant("a role proposed twice is counted once",
    verifyProposedRoles(source(), [
      { role: "burden-standard", quote: real, reason: "first" },
      { role: "burden-standard", quote: real, reason: "duplicate" },
    ]).length,
    1);

  group("the reader's judgement replaces the pattern screen for that source");
  const scope = {
    concepts: ["doctrine-a"],
    jurisdiction: "us-state",
    forum: "Los Angeles County Superior Court",
    governingSystems: ["us-state"] as const,
    reviewedAt: "2026-08-17",
  };
  const readRoles = new Map([["s1", [{ role: "burden-standard" as AuthorityCategory, quote: real, reason: "employer burden" }]]]);
  const withReader = reviewSourceForIssue(source(), { ...scope, modelRoles: readRoles } as never);
  invariantTrue("the read role is carried", withReader?.roles.includes("burden-standard") ?? false);
  invariantTrue("the receipt says a model read the text",
    (withReader?.review.note ?? "").includes("verified verbatim"));
  // The pattern list must not add back a role the reader considered and declined.
  invariant("the pattern screen does not top up a source the model read",
    withReader?.roles.filter((role) => role !== "controlling-authority" && role !== "burden-standard").length,
    0);

  group("no classifier means the pattern screen still runs");
  const withoutReader = reviewSourceForIssue(source(), scope as never);
  invariantTrue("an offline run still assigns what it safely can",
    withoutReader?.roles.includes("burden-standard") ?? false);
  invariantTrue("and says it was a pattern review, not a reading",
    (withoutReader?.review.note ?? "").includes("pattern review"));
}
