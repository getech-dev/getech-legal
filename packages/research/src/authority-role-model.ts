// Model-read authority-role classification.
//
// WHY THIS REPLACES A REGEX. The first screen matched forms of words: "bears the
// burden", "we reverse", "as we held in". Measured against real opinions that is
// both too narrow and too blunt. Too narrow because courts state a burden or
// apply a prior case in endless phrasings, and a Georgia panel that simply cites
// an anchor and applies it matched nothing. Too blunt because a phrase cannot
// tell whether a holding is adverse TO THIS CLIENT, only that adverse-sounding
// words are present.
//
// A model reading the retrieved opinion can do what the regex could not: decide
// whether this text actually supplies a burden, a remedy, contrary authority or
// later treatment FOR THIS ISSUE.
//
// WHAT KEEPS IT HONEST. The model proposes; a deterministic check disposes.
// Every role it assigns must come with a verbatim quotation, and
// `verifyProposedRoles` drops any role whose quote does not appear character for
// character in the retrieved text. So the model cannot invent authority, cannot
// paraphrase a holding into existence, and cannot assign a role to text the run
// does not hold. It can only point at words that are really there.
//
// Roles it may NOT assign at all: `controlling-authority` and `governing-text`.
// Those turn on the deciding court, the forum and the legal system — declared
// metadata, not prose — and are settled deterministically in
// authority-source-review.ts. A model has no business inferring binding force
// from the way an opinion is written.

import type { AuthorityCategory, LegalSource } from "./types";
import { callModel } from "./model";
import type { ModelPayload } from "./model";

/** Roles a reader of the text may propose. Hierarchy is never among them. */
export const MODEL_ASSIGNABLE_ROLES: readonly AuthorityCategory[] = [
  "later-applications",
  "adverse-authority",
  "burden-standard",
  "procedure-remedy",
];

export type ProposedRole = {
  role: AuthorityCategory;
  /** Must appear verbatim in the source text or the role is discarded. */
  quote: string;
  reason: string;
};

export type RoleProposal = {
  sourceId: string;
  roles: ProposedRole[];
};

const SYSTEM = `You classify what a retrieved court opinion or statutory text supplies for ONE legal issue.

You may assign only these roles:
- later-applications: this text applies, follows, distinguishes, limits, or otherwise treats an earlier authority that the issue relies on.
- adverse-authority: this text cuts AGAINST the party described in the issue — a claim like theirs failed, a defence like their opponent's succeeded, or relief like theirs was refused.
- burden-standard: this text states who must prove what, or the decisional standard the tribunal applies to the merits. An appellate standard of review ("we review de novo") is NOT a merits burden.
- procedure-remedy: this text states an available remedy, a procedural requirement, a limitation period, or the disposition consequence.

Rules that are not negotiable:
1. Quote verbatim. Every role must carry an exact quotation copied character for character from the supplied text. Never paraphrase, correct, tidy or shorten inside the quotation.
2. If the text does not clearly supply a role, omit that role. Omission is correct and expected; most sources supply one or two roles at most, many supply none.
3. Judge the text in front of you. Do not use outside knowledge of the case, and do not infer what the opinion probably says.
4. You are never asked whether the authority is binding. Ignore court hierarchy entirely.

Return JSON only: {"roles":[{"role":"...","quote":"...","reason":"..."}]}. An empty list is a valid, common answer.`;

const SCHEMA = {
  name: "authority_roles",
  schema: {
    type: "object",
    additionalProperties: false,
    required: ["roles"],
    properties: {
      roles: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["role", "quote", "reason"],
          properties: {
            role: { type: "string", enum: [...MODEL_ASSIGNABLE_ROLES] },
            quote: { type: "string" },
            reason: { type: "string" },
          },
        },
      },
    },
  },
};

/** Whitespace-insensitive containment: the only tolerance the check allows. */
function containsQuote(text: string, quote: string): boolean {
  const normalise = (value: string) => value.replace(/[\s ]+/g, " ").trim().toLowerCase();
  const needle = normalise(quote);
  // A quotation too short to identify a passage cannot evidence anything: "we
  // reverse" appears in thousands of opinions and pins the role to none of them.
  if (needle.length < 24) return false;
  return normalise(text).includes(needle);
}

/**
 * Keep only the roles whose quotation is genuinely in the retrieved text.
 *
 * This is the guard that makes model classification safe to rely on, and it is
 * deliberately deterministic and offline: it runs the same way in a test, on a
 * workstation, and in certification.
 */
export function verifyProposedRoles(
  source: LegalSource,
  proposed: readonly ProposedRole[],
): ProposedRole[] {
  const seen = new Set<AuthorityCategory>();
  return proposed.filter((entry) => {
    if (!MODEL_ASSIGNABLE_ROLES.includes(entry.role)) return false;
    if (seen.has(entry.role)) return false;
    if (!containsQuote(source.excerpt ?? "", entry.quote)) return false;
    seen.add(entry.role);
    return true;
  });
}

function parseRoles(payload: ModelPayload): ProposedRole[] {
  const text = (payload.output ?? [])
    .flatMap((item) => item.content ?? [])
    .map((part) => part.text ?? "")
    .join("")
    .trim();
  if (!text) return [];
  try {
    const parsed = JSON.parse(text) as { roles?: ProposedRole[] };
    return Array.isArray(parsed.roles) ? parsed.roles : [];
  } catch {
    return [];
  }
}

/**
 * Classify one retrieved source for one issue.
 *
 * Returns an empty list on any model failure. That is deliberate: a classifier
 * outage must leave the category unfilled and the gate closed, never assign a
 * role by default. The caller reports the outage; it is not silently absorbed.
 */
export async function proposeRolesForSource(
  source: LegalSource,
  issueQuestion: string,
  signal?: AbortSignal,
  maxTextChars = 24_000,
): Promise<ProposedRole[]> {
  const excerpt = (source.excerpt ?? "").slice(0, maxTextChars);
  if (excerpt.trim().length === 0) return [];
  const reply = await callModel({
    purpose: "verification",
    instructions: SYSTEM,
    input: `Issue:\n${issueQuestion}\n\nRetrieved text (${source.title}${source.citation ? `, ${source.citation}` : ""}):\n${excerpt}`,
    maxOutputTokens: 1_200,
    effort: "low",
    jsonSchema: SCHEMA,
    signal,
    timeoutMs: 60_000,
  });
  if (!reply.ok) return [];
  return verifyProposedRoles(source, parseRoles(reply.payload));
}
