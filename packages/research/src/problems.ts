// Preconditions, expressed as something a reader can act on.
//
// Every one of these is a state the system can legitimately be in — no key
// yet, nothing found, evidence too thin to be worth paying for. None of them
// is a crash, and none should reach the user as a raw error message or a red
// 500 in the console. Each carries what happened, why, and what to do next.

import type { ProblemCode, ResearchProblem } from "./types";

/** HTTP status per precondition. Only `unknown` is a genuine server fault. */
export const STATUS_FOR: Record<ProblemCode, number> = {
  invalid_question: 400,
  no_credential: 503,
  billing: 402,
  rate_limited: 429,
  no_evidence: 200, // A complete, honest answer: we looked and found nothing.
  thin_evidence: 200,
  provider_failure: 502,
  unknown: 500,
};

export const PROBLEMS = {
  invalidQuestion: (detail: string): ResearchProblem => ({
    code: "invalid_question",
    title: "That question cannot be searched",
    detail,
    remedy: "Rephrase it as a question of law between 12 and 2,000 characters.",
    retryable: false,
  }),

  noCredential: (): ResearchProblem => ({
    code: "no_credential",
    title: "The brief needs a synthesis key",
    detail:
      "Searching the repositories is free and already done — the evidence below is real. Writing the brief calls a model, and no key is configured for this account.",
    remedy: "Please contact your embedded AI consultant. The survey above does not need a key and is unaffected.",
    retryable: false,
  }),

  /**
   * The account cannot pay for the call. Deliberately says nothing about which
   * vendor, which balance, or where to top it up: a lawyer using the pilot can
   * do nothing with that, and a provider's billing URL is not something to put
   * in front of a client-facing screen.
   */
  billing: (): ResearchProblem => ({
    code: "billing",
    title: "There is an issue with billing",
    detail:
      "This workspace cannot reach the research models right now because of an account billing issue. Nothing you did caused this and no work has been lost.",
    remedy: "Please contact your embedded AI consultant.",
    retryable: false,
  }),

  rateLimited: (): ResearchProblem => ({
    code: "rate_limited",
    title: "The model is rate-limited right now",
    detail:
      "The evidence has been gathered and saved. The synthesis step was refused because the account is over its current rate limit.",
    remedy: "Ask again in a few minutes — the survey will not be repeated at any cost to you.",
    retryable: true,
  }),

  /**
   * Nothing found — but only say so when every repository actually answered.
   *
   * `degraded` names the repositories that failed, were unlicensed, or had no
   * key. If any did, this is NOT a statement about the law and must not read like
   * one: "the repositories returned no authority" invites a lawyer to conclude
   * there is nothing on the point, when the truth is that nobody looked.
   */
  noEvidence: (jurisdictions: string[], degraded: string[] = []): ResearchProblem => {
    const where = jurisdictions.join(", ").toUpperCase();
    if (degraded.length === 0) {
      return {
        code: "no_evidence",
        title: "Nothing came back for this question",
        detail: `Every connected repository (${where}) answered, and none held authority on this. Rather than reason from memory, nothing is asserted.`,
        remedy:
          "Try naming the statute, the doctrine, or the jurisdiction you have in mind — the search matches legal vocabulary, not general description.",
        retryable: false,
      };
    }
    return {
      code: "no_evidence",
      title: "The search came back empty, but it was not a complete search",
      detail:
        `No authority was retrieved for ${where} — and ${degraded.length} ` +
        `${degraded.length === 1 ? "repository" : "repositories"} did not answer properly ` +
        `(${degraded.join(", ")}). Treat this as an incomplete search, not as an absence of law.`,
      remedy:
        "Ask again shortly — a repository that failed this time usually answers on the next attempt.",
      retryable: true,
    };
  },

  thinEvidence: (usable: number, retrieved: number): ResearchProblem => ({
    code: "thin_evidence",
    title: "Not enough usable text to write a brief",
    detail:
      `${retrieved} record${retrieved === 1 ? "" : "s"} matched, but only ${usable} came back carrying the text of the decision or section. ` +
      "Drafting requires usable authority text, so a research summary was provided instead of a legal answer.",
    remedy:
      "The authorities found are listed on the desk and can be opened directly. Narrowing the question usually returns fuller text.",
    retryable: true,
  }),

  providerFailure: (detail: string): ResearchProblem => ({
    code: "provider_failure",
    title: "A repository could not be reached",
    detail,
    remedy: "The other repositories still returned what they had. Try again shortly.",
    retryable: true,
  }),

  unknown: (detail: string): ResearchProblem => ({
    code: "unknown",
    title: "The run did not complete",
    detail,
    remedy: "Try again. If it keeps happening, the logs will have the detail.",
    retryable: true,
  }),
} as const;

/** Map a thrown error onto the precondition it actually represents. */
export function problemFromError(err: unknown): ResearchProblem {
  const message = err instanceof Error ? err.message : String(err);
  // Billing is checked first and by wording, not status: a provider can return
  // an exhausted balance as 429, which would otherwise read as a rate limit and
  // tell the user to "try again in a few minutes" forever.
  if (/no credits|insufficient_quota|exceeded your current quota|billing|payment required|402/i.test(message)) {
    return PROBLEMS.billing();
  }
  if (/OPENAI_API_KEY|is configured|authentication|401/i.test(message)) {
    return PROBLEMS.noCredential();
  }
  if (/rate_limit|429|overloaded|too many requests/i.test(message)) return PROBLEMS.rateLimited();
  if (/HTTP \d{3}|timed out|fetch failed|ENOTFOUND|ECONNRESET/i.test(message)) {
    return PROBLEMS.providerFailure(message.slice(0, 200));
  }
  return PROBLEMS.unknown(message.slice(0, 200));
}
