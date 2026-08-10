// The mandatory closing caveat. Runbook §16 and the 90% gate require every
// displayed or exported research memo to END with this text: presence is not
// enough, placement is the requirement. Minor presentational changes are
// allowed by the gate, but every proposition below must survive them — so the
// canonical string lives here, once, and both the display and the exports
// import it rather than paraphrase it.
export const MANDATORY_CAVEAT =
  "This output is a legal research and brainstorming aid based on the facts, assumptions, authorities and repositories available during this run. It is not legal advice, does not certify that research is complete, and may not include every relevant or subsequent authority. A qualified lawyer should independently verify the cited materials, update the research and exercise professional judgment before relying on the analysis or communicating advice.";

// The propositions that must survive any presentational change. Each pattern is
// one claim the gate names; a caveat that drops any of them is incomplete.
export const CAVEAT_REQUIRED_PROPOSITIONS: readonly RegExp[] = [
  /research and brainstorming aid/i,
  /not legal advice/i,
  /does not certify that research is complete/i,
  /may not include every relevant or subsequent authority/i,
  /qualified lawyer/i,
  /independently verify/i,
  /update the research/i,
  /professional judgment/i,
];

/** Every required proposition is present in the given caveat text. */
export function caveatComplete(text: string): boolean {
  return CAVEAT_REQUIRED_PROPOSITIONS.every((pattern) => pattern.test(text));
}

/**
 * Final placement: nothing but whitespace may follow the caveat. "Present
 * somewhere above the licence notices" fails this on purpose — a reader's last
 * line must be the qualification, not an acknowledgement.
 */
export function endsWithMandatoryCaveat(text: string): boolean {
  return text.trimEnd().endsWith(MANDATORY_CAVEAT);
}

/**
 * A claim that the research is finished — the assertion this product must never
 * make, however good a run went.
 */
const COMPLETENESS_CLAIM =
  /\b(?:(?:the\s+)?(?:research|analysis)\s+is\s+(?:now\s+)?(?:complete|sufficient|exhaustive)|no\s+further\s+(?:research|authority)\s+is\s+(?:needed|required)|research\s+is\s+certified)\b/i;

/**
 * Does this document claim its research is complete?
 *
 * THE CAVEAT IS EXCLUDED BEFORE SCANNING, and that is the whole subtlety. The
 * mandatory caveat contains "does not certify that research is complete", so a
 * scan of the delivered document matches the one sentence whose entire purpose
 * is denying completeness. A checker built the obvious way therefore fails
 * hardest on the memos that are most correct — which is how this was found, on
 * the first end-to-end run, against a memo making no such claim.
 *
 * Removing the exact canonical string is deliberate rather than clever: any
 * looser rule (skip the last paragraph, ignore sentences containing "not")
 * would also excuse a real claim that happened to sit near a negation.
 */
export function claimsCompleteness(documentText: string): boolean {
  return COMPLETENESS_CLAIM.test(documentText.split(MANDATORY_CAVEAT).join(" "));
}
