// Runtime authority-role review, performed against retrieved primary text.
//
// WHY THIS EXISTS. Roles used to come only from `reviewedAuthority()` seeds in
// engine.ts — a hand-written table keyed by doctrine concept. Measured on the
// frozen 17-scenario US pilot panel, that table covered every mandatory role
// for 4 scenarios and left 13 with no reviewed controlling, adverse, later,
// burden or remedy source at all. Because the pre-synthesis gate vetoes a memo
// whose mandatory categories are unfilled, the seed-only design would have
// withheld the memo on 13 of 17 scenarios, including all 8 that currently pass.
// A research assistant that answers only the questions someone pre-curated is
// not a research assistant, and curating one anchor set per failing scenario is
// the scenario-answer hard-coding the programme forbids.
//
// WHAT THIS IS, PRECISELY. A screen over the FULL retrieved primary text and the
// repository's DECLARED court metadata. It is not a lawyer's judgment and does
// not claim to be. It exists so that a role assignment is:
//
//   - grounded in text the run actually holds (isSubstantive: no snippets, no
//     titles, no citation counts, no keyword hit on the user's question);
//   - auditable, because every assignment records the passage that produced it;
//   - doctrine-scoped, because roles are computed per issue and stamped with
//     that issue's concepts, so a source cannot carry a role into an adjacent
//     matter that merely shares vocabulary; and
//   - forum-scoped for controlling status, from the deciding court rather than
//     from anything the question said.
//
// It is deliberately WEAKER than a `reviewed-seed`, and records itself as
// `basis: "reviewed-source"` so a reader, a reviewer, and the gate can all tell
// the two apart. Where a seed and a screen disagree, the seed wins.

import { declaredCourtTier } from "./court-tiers";
import { isSubstantive } from "./evidence";
import { engagedBy, systemOf } from "./legal-system";
import type { LegalSystem } from "./legal-system";
import type { AuthorityCategory, LegalSource } from "./types";

export type SourceReviewScope = {
  /**
   * This issue's doctrine concepts.
   *
   * Recorded on the assignment as bookkeeping, NOT as proof of applicability:
   * a runtime review stamps the issue it ran for, so the stamp cannot also be
   * the evidence that the source belongs to that issue. The actual scoping
   * guards are upstream responsiveness filtering and `governingSystems` below.
   */
  concepts: readonly string[];
  jurisdiction: string;
  forum?: string;
  /** Legal systems the matter is governed by. Empty means unconstrained. */
  governingSystems?: readonly LegalSystem[];
  /**
   * Case names of the other authorities this issue relies on.
   *
   * A later-application role has to be treatment of one of these; without the
   * list no source can take the role, which is the safe direction.
   */
  peerAuthorityNames?: readonly string[];
  /** Stamped on the review so a role can be aged against a corpus refresh. */
  reviewedAt: string;
  /**
   * Roles a model read out of each source's text, already quote-verified.
   *
   * When present for a source these REPLACE the pattern screen for that source:
   * a reader that weighed the passage beats a list of phrasings. Absent — no
   * classifier configured, or the call failed — the screen still runs, so an
   * offline or degraded run keeps working instead of silently assigning nothing.
   */
  modelRoles?: ReadonlyMap<string, readonly { role: AuthorityCategory; quote: string; reason: string }[]>;
};

export type SourceRoleReview = {
  roles: AuthorityCategory[];
  review: NonNullable<LegalSource["authorityRoleReview"]>;
  /** role → the exact retrieved passage that produced the assignment. */
  evidence: Partial<Record<AuthorityCategory, string>>;
};

/**
 * Formulations that must appear in the RETRIEVED TEXT, not in the question.
 *
 * Each is a form of words a court or legislature uses when it is actually doing
 * the thing named, rather than a topic word. "Burden" alone is a topic word and
 * is not here; "bears the burden" is a court allocating one. The cost of the
 * narrower list is recall — a decision that allocates a burden in unusual words
 * is missed, and the category then fails closed, which is the safe direction.
 */
const ROLE_PATTERNS: Partial<Record<AuthorityCategory, RegExp>> = {
  // Merits burdens only. An appellate standard of review — "we review the grant
  // of summary judgment de novo" — says nothing about what the client must
  // prove, and treating the two as one category let a case satisfy the
  // burden-standard requirement without allocating any burden at all.
  // `arbitrary and capricious` is retained because in APA review it IS the
  // merits standard, not merely the posture.
  "burden-standard": /\b(bears? the burden|burden of (proof|persuasion|production)|burden (?:is|rests|shifts)|must (?:prove|establish|demonstrate|show) by|prima facie (?:case|showing)|by a preponderance of the evidence|by clear and convincing evidence|beyond a reasonable doubt|arbitrary,? and capricious|the elements of (?:a|the) (?:claim|cause of action)|to (?:prevail|recover),? (?:a|the) \w+ must)\b/i,
  "procedure-remedy": /\b(we (?:reverse|affirm|vacate|remand|render|reinstate)|reversed and remanded|remand(?:ed)? (?:for|to|without vacatur)|set aside the (?:rule|order|agency action)|entitled to (?:damages|injunctive relief|specific performance|attorney'?s? fees)|grant(?:ed|ing)? (?:of )?summary judgment is|motion to suppress|order(?:ing|ed)? a new trial|statute of limitations (?:bars|began to run|period)|judgment (?:notwithstanding the verdict|as a matter of law))\b/i,
  // Dispositions against a CLAIM, not rejections of an argument. "We reject the
  // employer's contention" is favourable to an employee and was previously
  // scored as adverse authority for them, which inverts the meaning of the
  // category. Only outcomes in which a claim or claimant lost survive here.
  "adverse-authority": /\b(fails? as a matter of law|(?:take|takes|took) nothing|affirm(?:ed|ing)? the (?:dismissal|summary judgment|take-nothing)|did not (?:establish|carry|meet) (?:her|his|their|its) burden|is not entitled to (?:relief|recovery)|declin(?:ed|ing) to (?:extend|adopt|recognize)|no (?:evidence|genuine issue) (?:of|that) )\b/i,
  "later-applications": /\b(as (?:we|the Court) (?:held|explained|recognized) in|following (?:our|the Supreme Court'?s?) decision in|applying \w+(?: v\.| ,)|under \w+ v\. \w+|distinguish(?:ed|ing) \w+ v\.|abrogated by|overruled (?:in part )?by|declin(?:ed|ing) to follow|reaffirm(?:ed|s) (?:our|the) holding)\b/i,
};

const ROLE_DETAIL: Partial<Record<AuthorityCategory, string>> = {
  "burden-standard": "The retrieved primary text states a burden or decisional standard in terms.",
  "procedure-remedy": "The retrieved primary text states a procedural disposition or remedial consequence in terms.",
  "adverse-authority": "The retrieved primary text records a holding or disposition against the position advanced.",
  "later-applications": "The retrieved primary text expressly applies, distinguishes, or treats a named prior authority.",
};

const STATES = [
  "alabama", "alaska", "arizona", "arkansas", "california", "colorado", "connecticut", "delaware",
  "florida", "georgia", "hawaii", "idaho", "illinois", "indiana", "iowa", "kansas", "kentucky",
  "louisiana", "maine", "maryland", "massachusetts", "michigan", "minnesota", "mississippi",
  "missouri", "montana", "nebraska", "nevada", "new hampshire", "new jersey", "new mexico",
  "new york", "north carolina", "north dakota", "ohio", "oklahoma", "oregon", "pennsylvania",
  "rhode island", "south carolina", "south dakota", "tennessee", "texas", "utah", "vermont",
  "virginia", "washington", "west virginia", "wisconsin", "wyoming", "district of columbia",
];

const CIRCUITS = [
  "first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth",
  "eleventh", "federal",
];

/**
 * The jurisdictions a matter's forum actually sits in.
 *
 * Measured defect this replaces: the gate compared a court's binding scope
 * against the raw forum string, so `Los Angeles County Superior Court` — which
 * never contains the word "California" — was held not to be bound by the
 * Supreme Court of California. Lawyers name the county far more often than the
 * state, so a substring test silently strips controlling authority from a large
 * share of real matters.
 *
 * Precedence is deliberate, strongest signal first:
 *
 *   1. the forum and declared jurisdiction — what the matter is actually
 *      pending in, and the only signal that is authoritative on its own;
 *   2. the issue's doctrine concepts — `california-whistleblower-retaliation`
 *      names its state, and concepts are matched from reviewed triggers rather
 *      than scanned out of free text, so this is a far safer resolver than the
 *      prose is;
 *   3. the question text, last and only when nothing above resolved.
 *
 * A Texas matter that mentions California in passing must not thereby acquire
 * California controlling authority, which is why prose never overrides a named
 * forum. When nothing resolves, no state token is produced and a state-scoped
 * role simply does not count — the safe direction.
 */
function scan(text: string, into: Set<string>): void {
  const lower = text.toLowerCase();
  // An immigration tribunal is its own hierarchy. Emitted as a token so a BIA
  // precedential decision reaches an immigration forum and nothing else.
  if (/immigration court|board of immigration appeals|bia|executive office for immigration review|eoir|immigration judge/.test(lower)) {
    into.add("us-immigration");
  }
  // Word-boundary matched, not substring. "New York Life Insurance" is a party,
  // not a forum, and a bare `includes` turned it into one.
  for (const state of STATES) {
    if (new RegExp(`\\b${state}\\b`).test(lower)) into.add(state);
  }
  for (const circuit of CIRCUITS) {
    if (new RegExp(`\\b${circuit} circuit\\b`).test(lower)) into.add(`${circuit} circuit`);
  }
  if (/\b(?:s\.?d\.?n\.?y\.?|e\.?d\.?n\.?y\.?)\b|southern district of new york|eastern district of new york/.test(lower)) {
    into.add("new york");
    into.add("second circuit");
  }
}

export function forumScopeTokens(
  jurisdiction: string,
  forum?: string,
  question?: string,
  concepts: readonly string[] = [],
): string[] {
  const tokens = new Set<string>();
  scan(`${jurisdiction} ${forum ?? ""}`, tokens);
  if (tokens.size === 0) scan(concepts.join(" ").replace(/-/g, " "), tokens);
  if (tokens.size === 0 && question) scan(question, tokens);
  return [...tokens];
}

/** Does a reviewed binding scope reach the forum this matter is pending in? */
export function bindingScopeReachesForum(
  bindingScope: readonly string[] | undefined,
  jurisdiction: string,
  forum?: string,
  question?: string,
  concepts: readonly string[] = [],
): boolean {
  const scope = bindingScope ?? [];
  if (scope.includes("us-all")) return true;
  const tokens = forumScopeTokens(jurisdiction, forum, question, concepts);
  return scope.some((token) => tokens.includes(token.toLowerCase()));
}

export type CourtAuthority = {
  /** Tokens a forum string must contain for this court to bind it. */
  bindingScope: string[];
  detail: string;
};

/**
 * What the DECIDING court binds, read off the court the repository declared.
 *
 * Nothing here consults the question. A federal court of appeals is scoped to
 * its own circuit and therefore does not bind a state forum, which is the
 * distinction the rubric's system-separation invariant is about: the Fifth
 * Circuit is persuasive in a Texas state trial court, not controlling, and a
 * scope of `us-all` would quietly erase that.
 */
export function courtBindingScope(source: LegalSource): CourtAuthority | null {
  const declared = (source.court ?? "").replace(/\s+/g, " ").trim();
  const court = declared.toLowerCase();
  if (!court) return null;

  if (/supreme court of the united states|^united states supreme court$|^u\.?s\.? supreme court$/.test(court)) {
    return { bindingScope: ["us-all"], detail: `${declared}: binds every United States forum on the federal question decided.` };
  }
  // The Board of Immigration Appeals is an agency tribunal that nevertheless
  // BINDS. Its precedential decisions are binding on every immigration judge
  // and on DHS nationwide (8 C.F.R. § 1003.1(g)), so lumping it with the
  // agencies that bind nobody was simply wrong on the law. Measured on dev-06:
  // an asylum matter before "Immigration Court in Newark / BIA" filled five of
  // six categories and could never fill controlling authority, because the one
  // body that actually controls it was scored as binding no one.
  //
  // The scope is immigration adjudication, not every US forum: a BIA decision
  // does not control a state contract dispute. `forumScopeTokens` emits the
  // matching token only for a forum that is itself an immigration tribunal.
  if (/board of immigration appeals|^b\.?i\.?a\.?$|executive office for immigration review/.test(court)) {
    return {
      bindingScope: ["us-immigration"],
      detail: `${declared}: precedential decisions bind immigration judges and DHS nationwide, and do not reach forums outside immigration adjudication.`,
    };
  }
  const circuit = CIRCUITS.find((name) =>
    new RegExp(`\\b${name} circuit\\b`).test(court) && /court of appeals|circuit/.test(court),
  );
  if (circuit && !/district court|bankruptcy/.test(court)) {
    return {
      bindingScope: [`${circuit} circuit`],
      detail: `${declared}: binding within that circuit only, and persuasive in any state forum.`,
    };
  }
  // A state court binds within its own state. Highest and intermediate
  // appellate courts are both admitted: an intermediate published decision is
  // controlling on the trial court a pilot matter is actually pending in.
  const state = STATES.find((name) => court.includes(name));

  // CourtListener declares each court's tier, and its search API returns the
  // court id on every hit, so where we have that id we use the declaration
  // instead of reading rank off the court's name. The name readers below stay as
  // the fallback, because the citation-lookup path returns no court id at all
  // (verified: its clusters carry neither `court` nor `court_id`).
  //
  // This is what fixes New York generically rather than by special case: `ny` is
  // declared a court of last resort and `nyappdiv`/`nyappterm` intermediate, so
  // the naming inversion never has to be reasoned about. It also repairs the
  // Appellate Term, which the hand-written New York branch below drops to `null`
  // — treating an intermediate appellate court as binding nobody.
  const tier = declaredCourtTier(source.providerCourtId);
  if (state && tier) {
    if (tier === "trial") return null;
    return {
      bindingScope: [state],
      detail: tier === "highest"
        ? `${declared}: the state's highest court, binding throughout ${state}. Tier declared by CourtListener for court id ${source.providerCourtId}.`
        : `${declared}: a state intermediate appellate court. Binding on trial courts in its own state, subject to district or departmental limits and intra-state splits that a lawyer must confirm for this forum. Tier declared by CourtListener for court id ${source.providerCourtId}.`,
    };
  }

  // NEW YORK INVERTS THE USUAL NAMING, so it is settled before the general
  // rules. Its trial court is the "Supreme Court"; its court of last resort is
  // the "Court of Appeals"; the "Appellate Division of the Supreme Court" sits
  // between them and binds by DEPARTMENT. Measured against the live model:
  // "New York Supreme Court, Westchester County" — a trial court — was reported
  // as "the state's highest court, binding throughout new york", and the "New
  // York Court of Appeals" was demoted to intermediate. Exactly backwards, and
  // the first of those is the failure this programme exists to prevent: a trial
  // decision presented as binding authority.
  if (state === "new york") {
    if (/appellate division/.test(court)) {
      return {
        bindingScope: [state],
        detail: `${declared}: a New York Appellate Division department. Binding on trial courts within its own department only; another department's holding is persuasive, and a lawyer must confirm the department for this forum.`,
      };
    }
    if (/court of appeals/.test(court)) {
      return { bindingScope: [state], detail: `${declared}: New York's court of last resort, binding throughout New York.` };
    }
    // A bare "Supreme Court" in New York is the TRIAL court. Trial courts bind
    // nobody, so it takes no controlling role at all.
    return null;
  }

  // "court of criminal appeals" is listed explicitly: it does not contain the
  // contiguous string "court of appeal", so Texas's and Oklahoma's highest
  // criminal courts were falling through and taking no controlling role at all.
  if (state && /supreme court|court of appeal|court of criminal appeals|appellate|superior court of pennsylvania|commonwealth court|district court of appeal/.test(court)) {
    // Intermediate courts are tested FIRST, because several states name an
    // intermediate court in words that contain a higher court's name.
    const intermediate = /appellate division|court of appeals? of [a-z ]+|district court of appeal|superior court of pennsylvania|commonwealth court/.test(court)
      && !/court of criminal appeals/.test(court);
    const highest = !intermediate && /supreme court|court of criminal appeals/.test(court);
    return {
      bindingScope: [state],
      // The intermediate case is stated as the qualified thing it is. State
      // appellate hierarchy is not uniform: New York's Appellate Division binds
      // by department, Florida's districts and Texas's courts of appeals can
      // split, and a decision from one is persuasive rather than binding in
      // another. Reporting that qualification is the honest position; asserting
      // statewide binding force for every intermediate court is not.
      detail: highest
        ? `${declared}: the state's highest court, binding throughout ${state}.`
        : `${declared}: a state intermediate appellate court. Binding on trial courts in its own state, subject to district or departmental limits and intra-state splits that a lawyer must confirm for this forum.`,
    };
  }
  // Federal district, bankruptcy, tax, agency and administrative tribunals bind
  // nobody. They stay available as persuasive material and simply take no
  // controlling role.
  return null;
}

/**
 * Does this source's legal system actually govern the matter?
 *
 * The rubric's system-separation invariant in executable form. A matter whose
 * governing systems are state-only does not acquire controlling federal
 * authority because a federal court outranks a state one; the federal decision
 * may be highly persuasive, and it may even be the reason the state rule exists,
 * but it is not the controlling authority for the question asked.
 *
 * Unresolved systems are admitted rather than dropped, matching `engagedBy`:
 * excluding everything we could not classify would trade a precision problem for
 * a recall problem, which is the worse of the two here.
 */
function systemGoverns(source: LegalSource, scope: SourceReviewScope): boolean {
  const governing = (scope.governingSystems ?? []).filter(Boolean);
  if (governing.length === 0) return true;
  const tag = systemOf(source);
  if (tag.systems.includes("unresolved")) return true;
  return engagedBy(tag, [...governing]);
}

/**
 * Does this opinion treat an authority the issue actually relies on?
 *
 * Matched on the distinctive surname in a case name — the "Carpenter" in
 * "Carpenter v. United States" — because that is how opinions refer to each
 * other in running text. Short and common names are skipped: "Smith" would
 * match half the corpus, and a false positive here is exactly the failure this
 * guard exists to stop.
 */
function namedIssueAuthority(text: string, scope: SourceReviewScope): string | undefined {
  for (const name of scope.peerAuthorityNames ?? []) {
    const surname = name.split(/\s+v\.?\s+/i)[0]?.trim().split(/\s+/).pop() ?? "";
    if (surname.length < 5) continue;
    if (new RegExp(`\\b${surname.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(text)) return name;
  }
  return undefined;
}

function treatsIssueAuthority(text: string, scope: SourceReviewScope): boolean {
  return Boolean(namedIssueAuthority(text, scope));
}

function nonPrecedential(source: LegalSource): boolean {
  return /unpublished|nonprecedential|non-precedential|memorandum|summary order/i.test(
    source.precedentialStatus ?? "",
  );
}

/**
 * The sentence a pattern matched, trimmed to something quotable in a receipt.
 *
 * The window is bounded on BOTH sides of the match. Reading back to the
 * previous full stop alone produced quotes that were mostly the preceding
 * passage when a sentence ran long, which makes the receipt useless for the
 * one job it has: letting a reader see the words the role was assigned from.
 */
function quote(text: string, match: RegExpMatchArray): string {
  const at = match.index ?? 0;
  const floor = Math.max(0, at - 200);
  const prior = text.lastIndexOf(".", at);
  const start = prior > floor ? prior + 1 : floor;
  const endDot = text.indexOf(".", at + match[0].length);
  const end = endDot === -1 ? Math.min(text.length, at + 240) : Math.min(endDot + 1, at + 400);
  return `${start > 0 && start === floor ? "…" : ""}${text.slice(start, end).replace(/\s+/g, " ").trim()}`.slice(0, 320);
}

/**
 * Review one retrieved source for one issue.
 *
 * Returns null when the source cannot carry any role — which is the ordinary
 * outcome for a metadata stub, a snippet, or a full opinion that simply does
 * not state a burden, a remedy, an adverse disposition or a treatment. A null
 * here is not a finding that no such authority exists; it is a finding that
 * THIS source does not supply one.
 */
export function reviewSourceForIssue(
  source: LegalSource,
  scope: SourceReviewScope,
): SourceRoleReview | null {
  // A role must rest on text the run actually holds. This single guard is what
  // keeps a search snippet, a title, or a citation count out of every branch
  // below, including the metadata-only controlling branch.
  if (!isSubstantive(source)) return null;

  const roles: AuthorityCategory[] = [];
  const evidence: SourceRoleReview["evidence"] = {};
  const notes: string[] = [];
  const text = source.excerpt;

  // System separation, enforced before rank. Court rank alone does not make a
  // decision controlling: a Supreme Court Title VII holding does not control a
  // pure state-statute question, and a circuit's reading of state law is never
  // controlling state law however senior the court. Both were live defects — a
  // `us-all` scope was previously accepted unconditionally.
  const binding = source.type === "case" && systemGoverns(source, scope) ? courtBindingScope(source) : null;
  if (binding && !nonPrecedential(source)) {
    roles.push("controlling-authority");
    evidence["controlling-authority"] = binding.detail;
    notes.push(binding.detail);
  }

  const read = scope.modelRoles?.get(source.id);
  if (read && read.length > 0) {
    for (const entry of read) {
      roles.push(entry.role);
      evidence[entry.role] = entry.quote.replace(/\s+/g, " ").trim().slice(0, 320);
      notes.push(entry.reason.slice(0, 160));
    }
  }

  for (const [role, pattern] of Object.entries(ROLE_PATTERNS) as [AuthorityCategory, RegExp][]) {
    // The reader already ruled on this source. Its judgement stands; the phrase
    // list must not add a role the reader considered and declined to give.
    if (read && read.length > 0) break;
    const match = text.match(pattern);
    if (!match) continue;
    // Later treatment has to be treatment OF SOMETHING THIS ISSUE RELIES ON.
    // A privacy decision that distinguishes an unrelated standing case was
    // previously enough to satisfy the validity-and-treatment reviewer, which
    // let the run report that treatment had been checked when the authority
    // actually relied on had never been looked at.
    if (role === "later-applications" && !treatsIssueAuthority(text, scope)) continue;
    roles.push(role);
    evidence[role] = quote(text, match);
    notes.push(ROLE_DETAIL[role] ?? role);
  }

  // A citing opinion IS a later application, whatever words it uses.
  //
  // Measured: requiring an explicit treatment formulation ("as we held in",
  // "following our decision in") missed opinions that simply cite the anchor and
  // apply it, which is how most courts actually write. The category then failed
  // closed on lanes that had genuinely retrieved later treatment.
  //
  // This is not the forbidden "an edge assigns a role". Three things must hold
  // together: the source arrived through the citation graph as an opinion citing
  // a seed, it carries full primary text, and that text names an authority this
  // issue actually relies on. An edge on its own still assigns nothing.
  if (!roles.includes("later-applications") &&
      source.retrievalMode === "citation-graph" &&
      treatsIssueAuthority(text, scope)) {
    roles.push("later-applications");
    const named = namedIssueAuthority(text, scope);
    evidence["later-applications"] = named
      ? `Retrieved as a citing opinion and its full text names ${named}.`
      : "Retrieved as a citing opinion whose full text names an authority this issue relies on.";
    notes.push("Citing opinion retrieved through the citation graph, carrying full text that names a relied-on authority.");
  }

  if (roles.length === 0) return null;

  const byReader = Boolean(read && read.length > 0);
  return {
    roles,
    review: {
      basis: "reviewed-source",
      reviewedAt: scope.reviewedAt,
      note: `${byReader
        ? "Model read the retrieved primary text and each role below is backed by a quotation verified verbatim against it"
        : "Automated pattern review of retrieved primary text"}: ${notes.join(" ")}`.slice(0, 600),
      applicableConcepts: [...scope.concepts],
      bindingScope: binding?.bindingScope,
    },
    evidence,
  };
}

/**
 * Apply the screen to an issue's sources, never overwriting a reviewed seed.
 *
 * The returned sources are COPIES. The same document retrieved for two issues
 * must be able to carry a role for one and not the other, so the role must not
 * be stamped onto the shared record.
 */
export function reviewSourcesForIssue(
  sources: readonly LegalSource[],
  scope: SourceReviewScope,
): LegalSource[] {
  return sources.map((source) => {
    if (source.authorityRoleReview?.basis === "reviewed-seed") return source;
    const reviewed = reviewSourceForIssue(source, scope);
    if (!reviewed) return source;
    return { ...source, authorityRoles: reviewed.roles, authorityRoleReview: reviewed.review };
  });
}
