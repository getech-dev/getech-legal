import type { Jurisdiction } from "./types";

// Query expansion: the bridge between how a lawyer asks and how the law is written.
//
// This exists because of a measured failure. Asked "when can a trustee in
// bankruptcy disclaim a commercial lease?", govinfo returned § 1302 "Trustee",
// § 1202 "Trustee" and § 1183 "Trustee" — and never surfaced 11 U.S.C. § 365,
// whose heading is literally "Executory contracts and unexpired leases".
// legislation.gov.uk returned nothing at all, though Insolvency Act 1986 s.178
// is titled "Power to disclaim onerous property".
//
// The questioner said "disclaim". The US Code says "reject". The UK Act says
// "disclaim onerous property". Quebec says "resiliate". Keyword search cannot
// cross that gap, so we cross it here.
//
// HAND-AUTHORED AND THEREFORE INCOMPLETE. A question in an area with no entry
// below still works — it falls back to content-word extraction — it just does
// not get the vocabulary bridge. Adding an area means adding an entry.

export type ExpandedQuery = {
  /** The question exactly as asked. */
  original: string;
  /** Content words from the question, stopwords removed. */
  terms: string[];
  /** Multi-word phrases worth searching as a unit. */
  phrases: string[];
  /** Names of the concepts that matched, for display and for debugging. */
  concepts: string[];
  /** Everything a lexical ranker should score against. */
  rankingTerms: string[];
};

type Concept = {
  id: string;
  /** Any of these appearing in the question activates the concept. */
  triggers: string[];
  /** How the sources actually phrase it. Searched, and used for ranking. */
  phrasings: string[];
  /**
   * Phrasings that only work in one jurisdiction, tried FIRST when the matter
   * is there.
   *
   * The same legal idea has a different name in each system, and searching a
   * repository in another system's vocabulary retrieves nothing. Measured on
   * 31 July 2026: a UK disclaimer question issued "executory contracts and
   * unexpired leases" and "reject an unexpired lease" — Bankruptcy Code § 365
   * language — at legislation.gov.uk, and `Insolvency Act 1986, s. 178` did not
   * appear in 61 results. The UK words for it are "disclaim onerous property".
   *
   * The generic `phrasings` list still runs after these, so a jurisdiction with
   * no entry loses nothing.
   */
  phrasingsBy?: Partial<Record<Jurisdiction, string[]>>;
};

const CONCEPTS: Concept[] = [
  {
    id: "lease-disclaimer-insolvency",
    triggers: [
      "disclaim",
      "disclaimer",
      "resiliate",
      "repudiate",
      "reject",
      "assume or reject",
      "unexpired lease",
      "chapter 11",
      "surrender the lease",
      "onerous",
    ],
    phrasings: [
      "executory contracts and unexpired leases",
      "reject an unexpired lease",
      "disclaimer of onerous property",
      "assume or reject",
      "unexpired lease of nonresidential real property",
      "executory contract",
      "onerous property",
      "rejection constitutes a breach",
      "resiliate a commercial lease",
    ],
    phrasingsBy: {
      uk: [
        "power to disclaim onerous property",
        "disclaimer of onerous property",
        "disclaimer of leaseholds",
      ],
      ca: ["resiliate a commercial lease", "disclaimer of an agreement"],
    },
  },
  {
    id: "executory-contracts",
    triggers: ["executory", "ongoing contract", "assume the contract", "adopt the contract"],
    phrasings: ["executory contract", "assume or reject", "assumption and assignment", "cure of defaults"],
  },
  {
    id: "lease-rejection-damages-cap",
    triggers: ["rejection damages", "rejection-damages", "landlord rejection", "damages claim limited", "claim cap", "damages cap", "damages calculation", "lease termination damages"],
    phrasings: [
      "claims of a lessor for damages resulting from termination of a lease",
      "allowance of claims or interests",
      "rent reserved by such lease",
      "11 USC 502 b 6",
    ],
  },
  {
    id: "insolvency-office-holder",
    triggers: ["trustee in bankruptcy", "liquidator", "administrator", "receiver", "office holder"],
    phrasings: [
      "trustee of the estate",
      "powers of the trustee",
      "liquidator",
      "administrator of the company",
      "property of the estate",
    ],
  },
  {
    id: "insolvency-avoidance-director",
    triggers: [
      "transaction at an undervalue",
      "transactions at an undervalue",
      "below-value transaction",
      "below-value transactions",
      "wrongful trading",
      "fraudulent trading",
      "preference payment",
    ],
    phrasings: [
      "transactions at an undervalue",
      "preferences",
      "wrongful trading",
      "fraudulent trading",
      "transactions defrauding creditors",
    ],
  },
  {
    id: "landlord-claims",
    triggers: ["landlord", "lessor", "rent arrears", "damages for breach of lease"],
    phrasings: [
      "claim of a lessor for damages",
      "limitation on landlord's claim",
      "rights of lessee",
      "termination of a lease",
    ],
  },
  {
    id: "miranda-custodial",
    triggers: ["miranda", "custodial interrogation", "right to remain silent", "caution"],
    phrasings: [
      "waiver of the right to counsel",
      "knowing and intelligent waiver",
      "custodial interrogation",
      "voluntariness of the confession",
    ],
  },
  {
    id: "franchise-disclosure",
    triggers: ["franchise", "franchisor", "franchisee"],
    phrasings: [
      "franchise disclosure document",
      "pre-sale disclosure",
      "prohibited representations",
      "earnings claim",
    ],
  },
  {
    id: "employment-dismissal",
    triggers: ["dismissal", "fired", "terminated employment", "redundancy", "wrongful termination"],
    phrasings: [
      "unfair dismissal",
      "constructive dismissal",
      "notice of termination",
      "reasonable notice",
    ],
  },
  {
    id: "restrictive-covenants",
    triggers: ["non-compete", "noncompete", "restrictive covenant", "non-solicit", "garden leave"],
    phrasings: [
      "restraint of trade",
      "restrictive covenant",
      "legitimate business interest",
      "reasonableness of the restraint",
    ],
  },
  {
    id: "data-protection",
    triggers: [
      "gdpr",
      "personal data",
      "data subject",
      "privacy notice",
      "data breach",
      "data transfer",
      "transfer personal data",
      "transfer of personal data",
    ],
    phrasings: [
      "General Data Protection Regulation 2016/679",
      "processing of personal data",
      "transfers of personal data to third countries",
      "lawful basis for processing",
      "rights of the data subject",
      "personal data breach notification",
    ],
  },
  {
    id: "limitation-periods",
    triggers: ["limitation period", "statute of limitations", "time barred", "prescription"],
    // Keep the generic bridge neutral. "Accrual of the cause of action" is a
    // useful civil-tort phrase, but it polluted employment-tribunal and public-
    // law searches whenever an alignment plan correctly mentioned a deadline.
    phrasings: ["limitation period", "time limit for bringing proceedings"],
  },
  {
    id: "directors-duties",
    triggers: ["director", "fiduciary duty", "breach of duty", "wrongful trading"],
    phrasings: [
      "duty to promote the success of the company",
      "duty of loyalty",
      "wrongful trading",
      "breach of fiduciary duty",
    ],
  },
  {
    id: "security-interests",
    triggers: ["security interest", "collateral", "charge over", "perfection", "lien"],
    phrasings: ["perfection of a security interest", "floating charge", "priority of competing claims"],
  },
  {
    id: "good-faith-performance",
    triggers: ["good faith", "bad faith", "honest performance", "contractual discretion", "fair dealing"],
    phrasings: [
      "duty of honest performance",
      "organizing principle of good faith",
      "implied covenant of good faith and fair dealing",
      "exercise of contractual discretion",
      "duty to exercise discretion reasonably",
    ],
  },
  {
    id: "contract-interpretation",
    triggers: ["interpretation", "construe", "construction of the contract", "ambiguity", "entire agreement"],
    phrasings: [
      "factual matrix",
      "objective intention of the parties",
      "plain and ordinary meaning",
      "parol evidence rule",
      "commercial absurdity",
    ],
  },
  {
    id: "misrepresentation",
    triggers: ["misrepresentation", "misled", "false statement", "reliance", "rescission"],
    phrasings: [
      "negligent misrepresentation",
      "fraudulent misrepresentation",
      "inducement to enter the contract",
      "rescission of the contract",
      "detrimental reliance",
    ],
  },
  {
    id: "damages-remoteness",
    // A bare request for damages appears in virtually every practice area. It
    // must not inject contract-remoteness vocabulary into tort, criminal,
    // immigration, employment, or public-law retrieval.
    triggers: ["remoteness", "consequential loss", "expectation loss"],
    phrasings: [
      "reasonable contemplation of the parties",
      "duty to mitigate",
      "expectation damages",
      "consequential and indirect losses",
      "limitation of liability clause",
    ],
  },
  {
    id: "commercial-lease-dilapidations",
    triggers: ["dilapidations", "disrepair", "repairing obligation", "redevelopment", "yielding-up"],
    phrasings: [
      "dilapidations redevelopment demolish",
      "diminution in value repairing obligations",
      "supersession redevelopment dilapidations",
      "measure of damages breach of repairing covenant",
    ],
  },
  {
    id: "negligence-duty",
    // Causation and foreseeability are cross-cutting legal ideas. Activating a
    // negligence expansion from either word alone produced duty-of-care results
    // for TUPE dismissals and other unrelated matters.
    triggers: ["negligence", "duty of care", "standard of care"],
    phrasings: [
      "existence of a duty of care",
      "reasonable foreseeability of harm",
      "breach of the standard of care",
      "proximate cause",
      "pure economic loss",
    ],
  },
  {
    id: "california-employee-restrictions",
    triggers: ["california employee", "california-based", "employee noncompetition", "employee non-compete", "out-of-state forum"],
    phrasings: ["contracts restraining lawful profession trade or business", "California employee noncompetition", "California choice of law employment"],
  },
  {
    id: "federal-trade-secrets",
    triggers: ["dtsa", "defend trade secrets act", "federal trade secret", "trade-secret claims", "trade secret claims"],
    phrasings: ["civil proceedings for misappropriation of trade secrets", "Defend Trade Secrets Act", "18 USC 1836"],
  },
  {
    id: "immigration-removability-definition",
    triggers: ["removability", "aggravated felony", "crime involving moral turpitude", "immigration definition of conviction", "categorical analysis"],
    phrasings: ["definitions alien conviction aggravated felony", "crime involving moral turpitude", "categorical approach immigration"],
  },
  {
    id: "immigration-cancellation",
    triggers: ["cancellation of removal", "lawful-permanent-resident cancellation", "lpr cancellation"],
    phrasings: ["cancellation of removal permanent residents", "inadmissible or deportable alien cancellation"],
  },
  {
    id: "immigration-protection",
    triggers: ["withholding of removal", "convention against torture", "cat protection", "asylum and withholding bars"],
    phrasings: ["eligibility for withholding of removal", "protection under the Convention Against Torture", "8 CFR 1208.16"],
  },
  {
    id: "texas-exclusionary-rule",
    triggers: ["texas statutory exclusionary rule", "texas exclusionary rule", "article 38.23", "art. 38.23"],
    phrasings: ["evidence obtained in violation of law Texas", "Texas Code of Criminal Procedure article 38.23"],
  },
  {
    id: "cellphone-search",
    triggers: ["cellphone", "cell phone", "phone search", "cloud extraction", "digital categories under a warrant"],
    phrasings: ["search incident to arrest digital information on a cell phone", "cell phone warrant particularity", "digital data search and seizure"],
  },
  {
    id: "texas-spoliation",
    triggers: ["texas spoliation", "cctv and inspection records", "lost after notice of a claim"],
    phrasings: ["Texas spoliation framework duty to preserve", "Brookshire Brothers Aldridge spoliation"],
  },
  {
    id: "texas-proportionate-responsibility",
    triggers: ["texas proportionate responsibility", "texas comparative responsibility", "responsible third parties", "claimant negligence"],
    phrasings: ["proportionate responsibility claimant percentage responsibility", "Texas Civil Practice and Remedies Code chapter 33"],
  },
  {
    id: "confidential-information-customer-relationships",
    triggers: [
      "customer relationship",
      "customer relationships",
      "confidential information",
      "trade secret",
      "trade-secret",
      "customer list",
      "customer knowledge",
    ],
    phrasings: [
      "protectable customer relationships",
      "trade secrets and confidential customer information",
      "employee general skills and knowledge",
      "customer solicitation and misappropriation",
    ],
  },
  {
    id: "premises-liability",
    triggers: [
      "premises liability", "premises-liability", "slip and fall", "dangerous condition",
      "rainwater", "pooled water", "property owner", "entrant status",
    ],
    phrasings: [
      "premises liability actual or constructive knowledge",
      "condition posed an unreasonable risk of harm",
      "owner exercised or retained control of premises",
      "invitee licensee trespasser duty",
      "slip and fall natural accumulation rainwater",
    ],
  },
  {
    id: "open-obvious-comparative-responsibility",
    triggers: [
      "open and obvious", "open-and-obvious", "known or obvious", "comparative fault",
      "comparative responsibility", "proportionate responsibility", "route choices", "necessary use",
    ],
    phrasings: [
      "open and obvious premises liability",
      "necessary use exception premises liability",
      "proportionate responsibility premises defect",
      "invitee knowledge of dangerous condition",
      "no duty warning open and obvious condition",
    ],
  },
  {
    id: "evidence-preservation-spoliation",
    triggers: [
      "evidence preservation", "preserve evidence", "preservation-related", "spoliation",
      "cctv", "surveillance video", "inspection records", "retention", "loss of evidence",
      "alteration", "authenticity", "evidentiary consequences",
    ],
    phrasings: [
      "spoliation duty to preserve evidence",
      "loss of surveillance video adverse inference",
      "inspection records preservation premises liability",
      "evidentiary sanctions destruction of evidence",
      "authentication surveillance recording business records",
    ],
  },
  {
    id: "unjust-enrichment",
    triggers: ["unjust enrichment", "restitution", "quantum meruit", "constructive trust", "disgorgement"],
    phrasings: [
      "enrichment of the defendant",
      "corresponding deprivation",
      "absence of juristic reason",
      "restitutionary remedy",
      "constructive trust",
    ],
  },
  {
    id: "arbitration",
    triggers: ["arbitration", "arbitral", "stay of proceedings", "arbitration clause", "seat of arbitration"],
    phrasings: [
      "agreement to arbitrate",
      "stay of court proceedings",
      "competence-competence",
      "setting aside an arbitral award",
      "enforcement of a foreign arbitral award",
    ],
  },
  {
    id: "injunctive-relief",
    triggers: ["injunction", "interim relief", "interlocutory", "specific performance", "undertaking as to damages"],
    phrasings: [
      "serious question to be tried",
      "irreparable harm",
      "balance of convenience",
      "specific performance of the agreement",
      "interlocutory injunction",
    ],
  },
  {
    id: "shareholder-remedies",
    triggers: ["oppression", "minority shareholder", "derivative action", "unfair prejudice", "winding up"],
    phrasings: [
      "oppression remedy",
      "unfairly prejudicial conduct",
      "reasonable expectations of the shareholder",
      "derivative action on behalf of the company",
      "just and equitable winding up",
    ],
  },
  {
    id: "confidentiality-trade-secrets",
    triggers: ["confidential information", "trade secret", "breach of confidence", "misappropriation", "nda"],
    phrasings: [
      "obligation of confidence",
      "misuse of confidential information",
      "reasonable steps to maintain secrecy",
      "springboard injunction",
      "misappropriation of a trade secret",
    ],
  },
  {
    id: "civil-procedure-disposition",
    triggers: ["summary judgment", "strike out", "pleadings", "cause of action", "no genuine issue"],
    phrasings: [
      "genuine issue requiring a trial",
      "no reasonable cause of action",
      "plain and obvious that the claim will fail",
      "burden on the moving party",
      "real prospect of success",
    ],
  },
];

// Words that carry no retrieval signal. Deliberately conservative: legal terms
// of art can look like filler ("notice", "party", "term") and must survive.
const STOPWORDS = new Set([
  "a", "an", "the", "and", "or", "but", "if", "of", "in", "on", "to", "for", "with", "from",
  "by", "at", "as", "is", "are", "was", "were", "be", "been", "being", "do", "does", "did",
  "can", "could", "will", "would", "shall", "should", "may", "might", "must", "have", "has",
  "had", "what", "when", "where", "which", "who", "whom", "whose", "why", "how", "that",
  "this", "these", "those", "there", "their", "them", "they", "it", "its", "i", "you", "we",
  "about", "into", "under", "over", "after", "before", "than", "then", "so", "such", "any",
  "all", "some", "no", "not", "only", "own", "same", "too", "very", "just", "also",
]);

export function contentWords(text: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of text.toLowerCase().replace(/[^a-z0-9\s§-]/g, " ").split(/\s+/)) {
    const word = raw.trim();
    if (word.length < 3 || STOPWORDS.has(word) || seen.has(word)) continue;
    seen.add(word);
    out.push(word);
  }
  return out;
}

export function expandQuery(
  question: string,
  jurisdictions: readonly Jurisdiction[] = [],
): ExpandedQuery {
  const lower = question.toLowerCase();
  const terms = contentWords(question);

  const phrases: string[] = [];
  const concepts: string[] = [];
  for (const concept of CONCEPTS) {
    const hit = concept.triggers.some((t) =>
      t.includes(" ") ? lower.includes(t) : terms.includes(t),
    );
    if (!hit) continue;
    concepts.push(concept.id);
    // The matter's own jurisdictions first. searchQueries takes the head of
    // this list, so ORDER is what decides whether a UK sweep is sent UK words.
    const ordered = [
      ...jurisdictions.flatMap((j) => concept.phrasingsBy?.[j] ?? []),
      ...concept.phrasings,
    ];
    for (const phrase of ordered) {
      if (!phrases.includes(phrase)) phrases.push(phrase);
    }
  }

  // Rank against the question's own words AND the vocabulary the sources use,
  // so a passage saying "reject an unexpired lease" scores for a question that
  // said "disclaim a commercial lease".
  const rankingTerms = [...terms];
  for (const phrase of phrases) {
    for (const word of contentWords(phrase)) {
      if (!rankingTerms.includes(word)) rankingTerms.push(word);
    }
  }

  return { original: question, terms, phrases, concepts, rankingTerms };
}

/**
 * Search strings to actually issue, most specific first.
 * The original question stays first — when a provider's relevance ranking is
 * good, it is still the best single query we have.
 */
export function searchQueries(expanded: ExpandedQuery, max = 4): string[] {
  const queries = [expanded.original, ...expanded.phrases];
  return queries.slice(0, max);
}
