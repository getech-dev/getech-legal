// What the runtime role screen may and may not conclude from retrieved text.
//
// The negative cases carry the weight here. A screen that assigns roles too
// readily is worse than no screen at all: it turns "we did not find controlling
// authority" into "here is your controlling authority", which is the single
// failure mode this programme cannot ship.

import { bindingScopeReachesForum, courtBindingScope, reviewSourceForIssue, reviewSourcesForIssue } from "../../src/authority-source-review";
import { buildAuthorityPlanIssue, authorityPlanMissingCategories } from "../../src/authority-plan";
import type { LegalSource } from "../../src/types";
import { group, invariant, invariantTrue } from "./harness";

const SCOPE = {
  concepts: ["doctrine-a"],
  jurisdiction: "us-state",
  forum: "Texas state courts, Travis County",
  reviewedAt: "2026-08-16",
};

// Long enough to clear the evidence-grade floor, with real sentence structure —
// a padded block would let a quote-window bug pass unnoticed.
const FILLER = "The parties dispute the scope of the statute and the record on appeal. "
  .repeat(14);

const opinion = (overrides: Partial<LegalSource>): LegalSource => ({
  id: "opinion",
  provider: "courtlistener",
  jurisdiction: "us",
  type: "case",
  title: "Example v. Example",
  citation: "1 S.W.3d 1",
  court: "Supreme Court of Texas",
  url: "https://example.invalid/opinion",
  excerpt: `${FILLER} The plaintiff bears the burden of proof on each element. We reverse and remand for a new trial.`,
  textCompleteness: "full",
  precedentialStatus: "Published",
  ...overrides,
});

export async function run(): Promise<void> {
  group("runtime authority-role review");

  const reviewed = reviewSourceForIssue(opinion({}), SCOPE);
  invariantTrue("a full-text state appellate opinion can take a controlling role",
    reviewed?.roles.includes("controlling-authority") ?? false);
  invariant("a runtime role records its weaker provenance", reviewed?.review.basis, "reviewed-source");
  invariantTrue("a runtime role is stamped with the issue's doctrine only",
    JSON.stringify(reviewed?.review.applicableConcepts) === JSON.stringify(["doctrine-a"]));
  invariantTrue("every assigned role records the passage it came from",
    (reviewed?.roles ?? []).every((role) => Boolean(reviewed?.evidence[role])));
  invariantTrue("the burden quote is the matching sentence, not the passage before it",
    (reviewed?.evidence["burden-standard"] ?? "").includes("bears the burden of proof"));

  // Text below the evidence-grade floor is discovery metadata. It must not
  // reach any role branch, including the metadata-driven controlling one.
  invariant("a search snippet cannot take any role",
    reviewSourceForIssue(opinion({ excerpt: "The plaintiff bears the burden and we reverse." }), SCOPE),
    null);
  invariant("a metadata-only record cannot take any role",
    reviewSourceForIssue(opinion({ textCompleteness: "snippet" }), SCOPE),
    null);
  invariant("an unpublished opinion takes no controlling role",
    reviewSourceForIssue(opinion({ precedentialStatus: "Unpublished" }), SCOPE)?.roles
      .includes("controlling-authority"),
    false);

  group("court hierarchy is read from the deciding court, never the question");
  invariant("the Supreme Court binds every United States forum",
    courtBindingScope(opinion({ court: "Supreme Court of the United States" }))?.bindingScope,
    ["us-all"]);
  invariant("a federal circuit binds only its own circuit",
    courtBindingScope(opinion({ court: "United States Court of Appeals for the Fifth Circuit" }))?.bindingScope,
    ["fifth circuit"]);
  invariant("a state appellate court binds only its own state",
    courtBindingScope(opinion({ court: "District Court of Appeal of Florida, Third District" }))?.bindingScope,
    ["florida"]);
  invariant("a federal district court binds nobody",
    courtBindingScope(opinion({ court: "United States District Court for the Eastern District of Virginia" })),
    null);
  // The BIA is the exception among agency tribunals: 8 C.F.R. 1003.1(g) makes
  // its precedential decisions binding on immigration judges and DHS
  // nationwide. Measured on dev-06 — an asylum matter could fill five of six
  // categories and never controlling authority, because the one body that
  // actually controls it was scored as binding no one.
  invariant("the BIA binds immigration adjudication",
    courtBindingScope(opinion({ court: "Board of Immigration Appeals" }))?.bindingScope,
    ["us-immigration"]);
  invariantTrue("a BIA decision reaches an immigration forum",
    bindingScopeReachesForum(["us-immigration"], "us-fed", "Immigration Court in Newark / BIA", "", []));
  // Scope, not rank: it binds immigration adjudication and nothing else.
  invariant("a BIA decision does not reach an ordinary civil forum",
    bindingScopeReachesForum(["us-immigration"], "us-state", "Texas state courts, Dallas County", "", []),
    false);
  invariant("a non-immigration agency tribunal still binds nobody",
    courtBindingScope(opinion({ court: "National Labor Relations Board" })),
    null);
  // NEW YORK INVERTS THE NAMING and was modelled exactly backwards. Measured:
  // "New York Supreme Court, Westchester County" — a TRIAL court — was reported
  // as "the state's highest court, binding throughout new york", while the New
  // York Court of Appeals was demoted to intermediate.
  invariantTrue("New York's Court of Appeals is its court of last resort",
    (courtBindingScope(opinion({ court: "New York Court of Appeals" }))?.detail ?? "").includes("last resort"));
  invariant("a New York trial court named 'Supreme Court' binds nobody",
    courtBindingScope(opinion({ court: "New York Supreme Court, Westchester County" })),
    null);
  invariantTrue("the Appellate Division is bound to its own department",
    (courtBindingScope(opinion({ court: "Appellate Division of the Supreme Court of the State of New York, First Department" }))?.detail ?? "")
      .includes("department"));
  // The New York carve-out must not disturb ordinary states.
  invariantTrue("Supreme Court of Texas is still highest",
    (courtBindingScope(opinion({ court: "Supreme Court of Texas" }))?.detail ?? "").includes("highest court"));

  // Measured on the certification host: a state's highest CRIMINAL court does
  // not contain the contiguous string "court of appeal", so it fell through the
  // tier test and could take no controlling role for any suppression matter.
  invariant("a state's highest criminal court binds its state",
    courtBindingScope(opinion({ court: "Court of Criminal Appeals of Texas" }))?.bindingScope,
    ["texas"]);
  invariantTrue("…and is recorded as a court of last resort, not an intermediate one",
    (courtBindingScope(opinion({ court: "Court of Criminal Appeals of Texas" }))?.detail ?? "")
      .includes("highest court"));

  // Every case below was raised by an independent adversarial review of this
  // module and confirmed against the code before being fixed.
  group("system separation outranks court rank");
  const stateOnly = { ...SCOPE, governingSystems: ["us-state"] as const };
  invariant("a federal decision is not controlling on a state-only question",
    reviewSourceForIssue(opinion({
      id: "scotus",
      court: "Supreme Court of the United States",
      jurisdiction: "us",
      provider: "govinfo",
    }), stateOnly)?.roles.includes("controlling-authority"),
    false);
  invariantTrue("…and the state court still is",
    reviewSourceForIssue(opinion({ id: "tex" }), stateOnly)?.roles.includes("controlling-authority") ?? false);
  invariantTrue("an unconstrained matter is not narrowed by the check",
    reviewSourceForIssue(opinion({ id: "any" }), SCOPE)?.roles.includes("controlling-authority") ?? false);

  group("later treatment must be treatment of this issue's own authority");
  const treating = opinion({
    id: "treats",
    excerpt: `${FILLER} As we held in Carpenter, the third-party doctrine does not reach pervasive location records. We reverse and remand.`,
  });
  invariant("a treatment phrase alone does not earn the role",
    reviewSourceForIssue(treating, SCOPE)?.roles.includes("later-applications"),
    false);
  invariantTrue("naming an authority the issue relies on does",
    reviewSourceForIssue(treating, { ...SCOPE, peerAuthorityNames: ["Carpenter v. United States"] })
      ?.roles.includes("later-applications") ?? false);
  invariant("treating an unrelated case does not",
    reviewSourceForIssue(treating, { ...SCOPE, peerAuthorityNames: ["Pickering v. Board of Education"] })
      ?.roles.includes("later-applications"),
    false);

  group("a citing opinion is a later application whatever words it uses");
  // Measured: most courts simply cite and apply, without saying "as we held in".
  const plainCiting = opinion({
    id: "citing",
    retrievalMode: "citation-graph",
    excerpt: `${FILLER} See Carpenter, 585 U.S. 296. The State concedes the warrant issued without particularity.`,
  });
  invariantTrue("a graph-retrieved opinion naming a relied-on authority qualifies",
    reviewSourceForIssue(plainCiting, { ...SCOPE, peerAuthorityNames: ["Carpenter v. United States"] })
      ?.roles.includes("later-applications") ?? false);
  // The three conditions are conjunctive — an edge alone still assigns nothing.
  invariant("a graph edge alone, naming no relied-on authority, does not qualify",
    reviewSourceForIssue(plainCiting, { ...SCOPE, peerAuthorityNames: ["Pickering v. Board of Education"] })
      ?.roles.includes("later-applications"),
    false);
  invariant("a graph-retrieved snippet does not qualify",
    reviewSourceForIssue(opinion({ id: "thin", retrievalMode: "citation-graph", excerpt: "See Carpenter." }),
      { ...SCOPE, peerAuthorityNames: ["Carpenter v. United States"] }),
    null);
  invariant("an ordinary search hit naming an authority does not qualify",
    reviewSourceForIssue({ ...plainCiting, retrievalMode: "search" },
      { ...SCOPE, peerAuthorityNames: ["Carpenter v. United States"] })
      ?.roles.includes("later-applications"),
    false);

  group("an adverse role needs an adverse outcome, not a rejected argument");
  invariant("rejecting the opponent's argument is not adverse to the client",
    reviewSourceForIssue(opinion({
      id: "favourable",
      excerpt: `${FILLER} We reject the employer's contention that the disclosure was unprotected. We reverse.`,
    }), SCOPE)?.roles.includes("adverse-authority"),
    false);
  invariantTrue("a claim that failed is adverse",
    reviewSourceForIssue(opinion({
      id: "lost",
      excerpt: `${FILLER} The plaintiff did not carry her burden, and the claim fails as a matter of law. We affirm the summary judgment.`,
    }), SCOPE)?.roles.includes("adverse-authority") ?? false);

  group("an appellate standard of review is not a merits burden");
  invariant("reviewing de novo does not establish who must prove what",
    reviewSourceForIssue(opinion({
      id: "sor",
      excerpt: `${FILLER} We review the grant of summary judgment de novo and consider the record afresh.`,
    }), SCOPE)?.roles.includes("burden-standard"),
    false);

  group("state appellate hierarchy is reported with its real limits");
  // New York now has its own branch, which states the departmental limit
  // directly rather than through the generic intra-state-split wording.
  invariantTrue("an intermediate court's departmental limits are stated",
    (courtBindingScope(opinion({ court: "Appellate Division of the Supreme Court of New York, Second Department" }))?.detail ?? "")
      .includes("department"));
  invariantTrue("a non-New York intermediate court keeps the generic split caveat",
    (courtBindingScope(opinion({ court: "Court of Appeals of Georgia" }))?.detail ?? "")
      .includes("intra-state splits"));
  invariantTrue("a state's highest court is not hedged the same way",
    (courtBindingScope(opinion({ court: "Supreme Court of Texas" }))?.detail ?? "").includes("highest court"));

  group("a forum is resolved to its jurisdiction, not string-matched");
  // Word-boundary matched, so a state name inside a longer word is not a forum.
  // The review also raised party names ("New York Life") appearing in the forum
  // field; that is malformed input this resolver does not attempt to detect, and
  // it is recorded as a known limit rather than claimed as handled.
  invariant("a state name inside a longer word is not a forum",
    bindingScopeReachesForum(["washington"], "us-state", "Washingtonville Municipal Court", "", []),
    false);
  // A genuinely two-forum matter must resolve to both. dev09 is pending in
  // Delaware and California at once, and dropping either would strip real
  // controlling authority from one side of the conflict.
  invariantTrue("a parallel-forum matter resolves to every forum it names",
    bindingScopeReachesForum(["california"], "us-state", "Delaware Court of Chancery / California Superior Court", "", []) &&
    bindingScopeReachesForum(["delaware"], "us-state", "Delaware Court of Chancery / California Superior Court", "", []));
  // The measured defect: lawyers name the county, not the state, so the raw
  // forum string for a Los Angeles matter contains no "California" at all.
  invariantTrue("a county trial court resolves to its state from the doctrine concept",
    bindingScopeReachesForum(["california"], "us-state", "Los Angeles County Superior Court", "",
      ["california-whistleblower-retaliation"]));
  invariant("a county forum with no state signal anywhere fails closed",
    bindingScopeReachesForum(["california"], "us-state", "Los Angeles County Superior Court", "", []),
    false);
  invariantTrue("a forum naming the state still resolves",
    bindingScopeReachesForum(["florida"], "us-state", "Florida state courts, Miami-Dade County", ""));
  invariantTrue("a circuit forum resolves to its circuit",
    bindingScopeReachesForum(["sixth circuit"], "us-fed", "U.S. District Court, N.D. Ohio / Sixth Circuit", ""));
  invariantTrue("SDNY shorthand resolves to the Second Circuit when it appears in an advisory question",
    bindingScopeReachesForum(["second circuit"], "us-fed", undefined, "How do SDNY and EDNY assess control?", []));
  invariant("a sister state does not reach this forum",
    bindingScopeReachesForum(["california"], "us-state", "Texas state courts, Dallas County", ""),
    false);
  invariant("a circuit does not reach a state trial forum",
    bindingScopeReachesForum(["fifth circuit"], "us-state", "Texas state courts, Travis County", ""),
    false);
  invariantTrue("the Supreme Court reaches every forum",
    bindingScopeReachesForum(["us-all"], "us-state", "Los Angeles County Superior Court", ""));
  // The question is a fallback only. A Texas matter that mentions California in
  // passing must not thereby acquire California controlling authority.
  invariant("a named forum outranks a state mentioned in the question",
    bindingScopeReachesForum(["california"], "us-state", "Texas state courts, Dallas County",
      "The seller compared the goods to a California supplier's specification."),
    false);
  invariantTrue("the question supplies the state only when nothing else does",
    bindingScopeReachesForum(["california"], "us-state", undefined,
      "Research California Labor Code section 1102.5 retaliation for our client."));

  group("runtime roles cannot leak across forum or doctrine");
  const circuitInStateForum = buildAuthorityPlanIssue({
    issueId: "i1",
    question: "What controls in the Texas state forum?",
    jurisdiction: "us-state",
    forum: "Texas state courts, Travis County",
    concepts: ["doctrine-a"],
    providerDegraded: false,
    reviewedAt: "2026-08-16",
    sources: [opinion({ id: "ca5", court: "United States Court of Appeals for the Fifth Circuit" })],
  });
  invariantTrue("a circuit decision is not controlling in a state forum",
    authorityPlanMissingCategories(circuitInStateForum).includes("controlling-authority"));

  const otherDoctrine = buildAuthorityPlanIssue({
    issueId: "i2",
    question: "Does a source reviewed for one doctrine answer another?",
    jurisdiction: "us-state",
    forum: "Texas state courts",
    concepts: ["doctrine-b"],
    providerDegraded: false,
    reviewedAt: "2026-08-16",
    // Pre-stamped for doctrine-a, exactly as a neighbouring issue would leave it.
    sources: [{
      ...opinion({ id: "stamped" }),
      authorityRoles: ["controlling-authority", "adverse-authority", "later-applications"],
      authorityRoleReview: {
        basis: "reviewed-seed" as const,
        reviewedAt: "2026-08-16",
        note: "Reviewed at source level for the neighbouring doctrine only, not for this issue.",
        applicableConcepts: ["doctrine-a"],
        bindingScope: ["texas"],
      },
    }],
  });
  invariantTrue("a role reviewed for a neighbouring doctrine cannot fill this issue",
    authorityPlanMissingCategories(otherDoctrine).includes("controlling-authority"));

  // MEASURED on dev-01: a sub-issue's question often matches no concept in the
  // vocabulary, so its concepts are []. The gate then compared against an empty
  // list and rejected every role forever — three of five issues satisfied only
  // governing-text while the classifier had assigned 16+ evidenced roles.
  group("an issue with no doctrine concepts is not gated into emptiness");
  const noConcepts = buildAuthorityPlanIssue({
    issueId: "i-noconcepts",
    question: "What categories of compensatory damages may be recoverable here?",
    jurisdiction: "us-state",
    forum: "Texas state courts",
    concepts: [],
    providerDegraded: false,
    reviewedAt: "2026-08-19",
    sources: [opinion({ id: "nc1" })],
  });
  invariantTrue("roles still count when the issue resolved no concepts",
    !authorityPlanMissingCategories(noConcepts).includes("controlling-authority"));

  group("a CourtListener-declared tier outranks reading rank off the court name");
  // The declared tier is the fix for New York's naming inversion, and it has to
  // beat the name readers rather than merely agree with them.
  invariantTrue("court id `ny` is the state's highest court",
    (courtBindingScope(opinion({ court: "New York Court of Appeals", providerCourtId: "ny" }))?.detail ?? "")
      .includes("highest court"));
  invariantTrue("court id `nyappdiv` is intermediate",
    (courtBindingScope(opinion({ court: "Appellate Division of the Supreme Court of the State of New York", providerCourtId: "nyappdiv" }))?.detail ?? "")
      .includes("intermediate appellate court"));
  // The Appellate Term is the case the hand-written New York branch got wrong:
  // it matches neither "appellate division" nor "court of appeals", so the name
  // reader dropped an intermediate appellate court to binding nobody.
  invariantTrue("the Appellate Term is intermediate, not a trial court",
    (courtBindingScope(opinion({ court: "Appellate Terms of the Supreme Court of New York", providerCourtId: "nyappterm" }))?.detail ?? "")
      .includes("intermediate appellate court"));
  invariantTrue("a declared tier says which court declared it",
    (courtBindingScope(opinion({ court: "New York Court of Appeals", providerCourtId: "ny" }))?.detail ?? "")
      .includes("declared by CourtListener"));

  // CourtListener files these under the same `SA` code as the real intermediate
  // courts. Admitting that code wholesale would republish the New York bug in
  // Delaware and Connecticut, so each one must still bind nobody.
  invariant("Delaware's Court of Chancery binds nobody despite its `SA` code",
    courtBindingScope(opinion({ court: "Court of Chancery of Delaware", providerCourtId: "delch" })),
    null);
  invariant("Connecticut's Superior Court binds nobody despite its `SA` code",
    courtBindingScope(opinion({ court: "Connecticut Superior Court", providerCourtId: "connsuperct" })),
    null);
  // Same word, opposite answer, which is why the fragment cannot decide it.
  invariantTrue("Pennsylvania's Superior Court is still intermediate appellate",
    (courtBindingScope(opinion({ court: "Superior Court of Pennsylvania" }))?.detail ?? "")
      .includes("intermediate appellate court"));

  // Absence of an id is the normal case on the citation-lookup path, which
  // returns no court identifier at all. It must not read as "binds nobody".
  invariantTrue("a source with no court id still falls back to the name readers",
    (courtBindingScope(opinion({ court: "New York Court of Appeals" }))?.detail ?? "")
      .includes("last resort"));
  invariantTrue("an unknown court id also falls back rather than vetoing",
    (courtBindingScope(opinion({ court: "Supreme Court of Texas", providerCourtId: "not-a-real-court" }))?.detail ?? "")
      .includes("highest court"));

  group("runtime review never overwrites a source-level reviewed seed");
  const seeded: LegalSource = {
    ...opinion({ id: "seeded" }),
    authorityRoles: ["burden-standard"],
    authorityRoleReview: {
      basis: "reviewed-seed",
      reviewedAt: "2026-08-16",
      note: "Official reporter text reviewed at source level; the role set is deliberately narrow.",
      applicableConcepts: ["doctrine-a"],
    },
  };
  const after = reviewSourcesForIssue([seeded], SCOPE)[0];
  invariant("the seed's narrower role set survives the screen", after.authorityRoles, ["burden-standard"]);
  invariant("the seed keeps its stronger provenance", after.authorityRoleReview?.basis, "reviewed-seed");

  group("a role assignment is per issue, not written back to the shared record");
  const shared = opinion({ id: "shared" });
  reviewSourcesForIssue([shared], SCOPE);
  invariant("reviewing an issue does not mutate the retrieved source", shared.authorityRoles, undefined);
}
