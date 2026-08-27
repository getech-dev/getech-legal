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
  /** Every phrase must appear; used where a generic phrase is unsafe alone. */
  allOf?: string[];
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
    // Generic "damages cap" and "claim cap" language occurs throughout tort,
    // employment and regulatory law. Require the lease/rejection context before
    // injecting Bankruptcy Code § 502 vocabulary or its targeted anchor.
    triggers: ["rejection damages", "rejection-damages", "landlord rejection", "lease damages claim limited", "lease claim cap", "lease damages cap", "lease damages calculation", "lease termination damages"],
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
    id: "new-york-ucc-installment-contract",
    triggers: [
      "installment contract",
      "installment-contract",
      "future installments",
      "substantial impairment",
      "seal-strength specifications",
    ],
    phrasings: [
      "UCC installment contract substantial impairment",
      "nonconforming installment cure",
      "breach of the whole installment contract",
      "rightful rejection revocation cover damages",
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
    triggers: ["miranda", "custodial interrogation", "right to remain silent", "talk to a lawyer", "caution"],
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
    id: "uk-digital-assets-property",
    triggers: [
      "cryptoasset",
      "cryptoassets",
      "digital asset property",
      "wrong counterparty wallet",
      "mistaken cryptoasset transfer",
    ],
    phrasings: [],
    phrasingsBy: {
      uk: [
        "Property Digital Assets Act personal property rights digital electronic",
        "mistaken cryptoasset transfer proprietary tracing freezing disclosure persons unknown",
      ],
    },
  },
  {
    id: "federal-family-medical-leave",
    triggers: [
      "fmla",
      "family and medical leave",
      "medical leave reinstatement",
      "medical leave restoration",
      "return from medical leave",
    ],
    phrasings: [
      "Family and Medical Leave Act restoration equivalent position",
      "FMLA interference restoration restructuring position eliminated",
      "FMLA retaliation discrimination remedies",
      "maintenance of health benefits during leave",
    ],
  },
  {
    id: "warrantless-home-emergency-aid",
    triggers: [
      "emergency aid",
      "emergency-aid",
      "community caretaking",
      "community-caretaking",
      "welfare check",
      "warrantless home",
      "warrantless entry",
    ],
    phrasings: [
      "Fourth Amendment emergency aid warrantless home entry objectively reasonable basis",
      "community caretaking exception home Caniglia",
      "exigent circumstances emergency assistance occupant home",
      "Brigham City Michigan v Fisher emergency aid",
    ],
  },
  {
    id: "second-amendment-felon-possession",
    triggers: [
      "922(g)(1)",
      "922 g 1",
      "felon in possession",
      "firearm-possession ban",
      "firearm possession ban",
      "federal firearm-possession",
      "federal firearm possession",
      "as-applied second amendment",
      "as applied second amendment",
    ],
    phrasings: [
      "18 USC 922(g)(1) as applied Second Amendment nonviolent predicate",
      "Range v Attorney General felon possession historical tradition",
      "Bruen Rahimi firearm regulation historical tradition",
      "circuit split nonviolent felon Second Amendment",
    ],
  },
  {
    id: "montana-outfitter-discipline",
    triggers: [
      "montana licensing sanction",
      "montana outfitter",
      "board of outfitters",
      "montana administrative rules",
    ],
    phrasings: [
      "Montana outfitter grounds denial suspension revocation license",
      "Montana Administrative Procedure Act license contested case notice hearing",
      "Montana contested case judicial review exhaustion scope of review",
      "Administrative Rules of Montana Board of Outfitters discipline suspension",
    ],
  },
  {
    id: "washington-data-exposure-negligence",
    triggers: [
      "washington consumers whose data",
      "washington data breach",
      "data was exposed",
      "data exposure without",
      "data mishandling",
    ],
    phrasings: [
      "Washington negligence data breach duty injury economic loss",
      "data exposure negligence no misuse standing damages",
      "Washington consumer personal information security breach duty",
      "persuasive data breach negligence future identity theft injury",
    ],
  },
  {
    id: "colorado-construction-delay-remedies",
    triggers: [
      "denver developer",
      "colorado law on termination for delay",
      "time-of-the-essence clause",
      "liquidated-damages rate",
      "payment-withholding and backcharge",
    ],
    phrasings: [
      "Colorado construction contract termination delay notice opportunity to cure",
      "Colorado liquidated damages reasonable estimate penalty construction delay",
      "Colorado contractor progress payment withholding backcharge",
      "Colorado substantial performance owner termination counterclaim",
    ],
  },
  {
    id: "freight-broker-negligence-preemption",
    triggers: [
      "freight broker",
      "unsafe carrier selection",
      "broker-negligence",
      "broker negligence",
      "carrier selection",
    ],
    phrasings: [
      "FAAAA freight broker negligent selection preemption safety exception",
      "49 USC 14501(c) broker services motor vehicle safety regulatory authority",
      "Ninth Circuit Miller C.H. Robinson negligent selection broker",
      "circuit split freight broker negligence preemption safety exception",
    ],
  },
  {
    id: "texas-theft-immigration-consequences",
    triggers: [
      "texas state-jail felony theft",
      "texas theft",
      "aggravated-felony theft",
      "aggravated felony theft",
      "crime involving moral turpitude",
    ],
    phrasings: [
      "Texas Penal Code 31.03 categorical approach crime involving moral turpitude",
      "Texas theft intent to deprive divisible minimum conduct Fifth Circuit",
      "8 USC 1227(a)(2) CIMT aggravated felony theft removal",
      "8 USC 1101(a)(43)(G) theft offense term imprisonment one year",
    ],
  },
  {
    id: "uk-latent-damage-limitation",
    triggers: ["latent damage", "date-of-knowledge", "date of knowledge", "longstop", "standstill agreement"],
    phrasings: [],
    phrasingsBy: { uk: ["Limitation Act 1980 latent damage date of knowledge longstop", "contract limitation negligence latent defects"] },
  },
  {
    id: "uk-b2b-exclusion-termination",
    triggers: ["ucta 1977", "ucta", "liability cap", "exclusion of loss-of-profits", "exclusion of loss of profits"],
    phrasings: [],
    phrasingsBy: { uk: ["Unfair Contract Terms Act 1977 reasonableness business liability", "contractual termination common law termination affirmation election"] },
  },
  {
    id: "uk-hra-public-protest",
    triggers: ["human rights act", "peaceful assembly", "proportionality", "public-sector equality duty", "public sector equality duty"],
    phrasings: [],
    phrasingsBy: { uk: ["Human Rights Act public authority unlawful act proceedings remedy", "public sector equality duty local authority protest"] },
  },
  {
    id: "uk-crossborder-contract-timebars",
    triggers: ["scottish prescription", "english limitation", "forum contested", "court of session"],
    phrasings: [],
    phrasingsBy: { uk: ["Scotland contractual obligation prescription discovery", "England contract limitation cross-border forum"] },
  },
  {
    id: "wales-renting-homes-possession",
    triggers: [
      "contract-holder",
      "section 173 notice",
      "written statement of the occupation contract",
      "fitness for human habitation",
      "retaliatory possession",
      "retaliatory eviction",
      "renting homes wales",
    ],
    phrasings: [],
    phrasingsBy: {
      uk: [
        "Renting Homes Wales written statement standard occupation contract",
        "section 173 landlord notice minimum notice possession",
        "fitness for human habitation repair retaliatory possession claim",
      ],
    },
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
    id: "uk-tupe-service-transfer",
    triggers: [
      "tupe",
      "service-provision change",
      "service provision change",
      "incoming contractor",
      "outgoing contractor",
      "transfer-related dismissal",
      "eto defence",
      "eto defense",
    ],
    phrasings: [],
    phrasingsBy: {
      uk: [
        "Transfer of Undertakings Protection of Employment service provision change",
        "TUPE transfer dismissal economic technical organisational reason",
        "TUPE information consultation complaint compensation",
      ],
    },
  },
  {
    id: "california-employee-restrictions",
    triggers: ["california employee", "california-based", "employee noncompetition", "employee non-compete", "out-of-state forum"],
    phrasings: ["contracts restraining lawful profession trade or business", "California employee noncompetition", "California choice of law employment"],
  },
  {
    id: "california-whistleblower-retaliation",
    triggers: ["section 1102.5", "section 1102.6", "california whistleblower", "cal/osha", "lawson v.", "lawson decision"],
    phrasings: [],
    phrasingsBy: {
      us: [
        "California Labor Code 1102.5 protected disclosure retaliation",
        "California Labor Code 1102.6 contributing factor clear and convincing evidence",
      ],
    },
  },
  {
    id: "florida-property-claim-conditions",
    triggers: ["florida homeowner", "examination under oath", "burst-pipe", "burst pipe", "post-loss conditions"],
    phrasings: [],
    phrasingsBy: {
      us: [
        "Florida property insurance notice of claim suit deadline",
        "Florida examination under oath post-loss condition prejudice",
      ],
    },
  },
  {
    id: "florida-um-bad-faith",
    triggers: ["underinsured-motorist", "underinsured motorist", "uninsured-motorist", "uninsured motorist", "um claim", "um coverage", "later bad-faith", "later bad faith", "first-party bad-faith", "first party bad faith", "fridman"],
    allOf: ["florida", "bad faith"],
    phrasings: [
      "Florida uninsured motorist coverage damages determination",
      "Florida first party insurance bad faith conditions precedent",
      "Florida UM excess verdict bad faith statutory change",
    ],
  },
  {
    id: "texas-deceptive-trade-practices",
    triggers: ["texas deceptive-trade-practices", "texas deceptive trade practices", "texas consumers", "dtpa"],
    allOf: ["texas", "deceptive"],
    phrasings: [
      "Texas DTPA consumer producing cause reliance false misleading deceptive act",
      "Texas DTPA exemptions defenses presuit notice",
      "Texas DTPA economic damages mental anguish knowing intentional attorney fees",
    ],
  },
  {
    id: "texas-healthcare-liability-timing",
    triggers: [
      "health-care liability claim",
      "health care liability claim",
      "medical claim",
      "medical malpractice",
      "surgical sponge",
      "expert report prerequisite",
      "chapter 74",
    ],
    phrasings: [
      "Texas health care liability statute of limitations repose",
      "medical liability presuit notice authorization",
      "health care liability expert report deadline dismissal",
    ],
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
    id: "asylum-one-year-exceptions",
    triggers: ["one-year filing deadline", "one year filing deadline", "changed circumstances", "extraordinary circumstances"],
    phrasings: [],
    phrasingsBy: {
      us: [
        "asylum application one year after arrival changed circumstances extraordinary circumstances",
        "8 USC 1158 filing deadline exceptions",
        "8 CFR 1208.4 changed circumstances extraordinary circumstances",
      ],
    },
  },
  {
    id: "texas-exclusionary-rule",
    triggers: ["texas statutory exclusionary rule", "texas exclusionary rule", "article 38.23", "art. 38.23"],
    allOf: ["texas", "statutory exclusionary rule"],
    phrasings: ["evidence obtained in violation of law Texas", "Texas Code of Criminal Procedure article 38.23"],
  },
  {
    id: "cellphone-search",
    triggers: ["cellphone", "cell phone", "phone search", "cloud extraction", "digital categories under a warrant", "geofence"],
    phrasings: ["search incident to arrest digital information on a cell phone", "cell phone warrant particularity", "geofence location history search probable cause particularity", "digital data search and seizure"],
  },
  {
    id: "texas-spoliation",
    triggers: ["texas spoliation", "cctv and inspection records", "lost after notice of a claim"],
    allOf: ["texas", "spoliation"],
    phrasings: ["Texas spoliation framework duty to preserve", "Brookshire Brothers Aldridge spoliation"],
  },
  {
    // Texas notice doctrine is specific enough that the generic
    // premises-liability concept retrieves the wrong state's cases. `allOf`
    // keeps it out of a California or New York matter.
    id: "texas-premises-liability",
    // `allOf` is OR-ed with `triggers`, not AND-ed: a bare trigger fires the
    // concept on its own. So every trigger here has to name Texas, or a
    // California slip-and-fall would seed Texas authority. The general
    // vocabulary belongs in allOf, where both words must appear.
    triggers: [
      "texas premises liability", "texas slip and fall", "texas invitee",
      "texas constructive notice", "texas constructive knowledge",
    ],
    allOf: ["texas", "premises"],
    phrasings: [
      "actual or constructive knowledge of the condition",
      "condition posed an unreasonable risk of harm",
      "so long that it should have been discovered",
      "method of display continual source of slippery material",
      "time-notice rule constructive notice slip and fall",
    ],
  },
  {
    id: "texas-proportionate-responsibility",
    triggers: ["texas proportionate responsibility", "texas comparative responsibility", "responsible third parties", "claimant negligence"],
    allOf: ["texas", "comparative responsibility"],
    phrasings: ["proportionate responsibility claimant percentage responsibility", "Texas Civil Practice and Remedies Code chapter 33"],
  },
  {
    id: "public-employee-speech-retaliation",
    triggers: [
      "public employee speech",
      "citizen speech",
      "first amendment retaliation",
      "spoke as an employee",
      "official duties line",
      "pickering balance",
      "qualified immunity",
      "municipal liability",
    ],
    phrasings: [
      "public employee citizen speech official duties matter of public concern",
      "Pickering balance workplace disruption",
      "First Amendment retaliation qualified immunity municipal policy custom",
    ],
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
    id: "texas-administrative-review",
    triggers: [
      "texas apa",
      "state office of administrative hearings",
      "soah",
      "motion for rehearing",
      "substantial-evidence review",
      "substantial evidence review",
    ],
    phrasings: [
      "Texas agency change administrative law judge findings",
      "motion for rehearing prerequisite judicial review",
      "substantial evidence agency decision",
      "petition for judicial review administrative procedure",
    ],
  },
  {
    id: "federal-apa-post-chevron",
    triggers: [
      "administrative procedure act challenge",
      "end of chevron deference",
      "chevron deference",
      "chevron framework",
      "chevron step two",
      "chevron u.s.a.",
      "loper bright",
      "arbitrary-and-capricious",
      "arbitrary and capricious",
      "scope of vacatur",
    ],
    phrasings: [],
    phrasingsBy: {
      us: [
        "5 USC 706 decide all relevant questions of law arbitrary capricious set aside",
        "Loper Bright agency statutory interpretation independent judgment persuasive weight",
        "APA vacatur set aside agency action remedial scope",
      ],
    },
  },
  {
    id: "georgia-trucking-punitives",
    triggers: [
      "georgia punitive damages",
      "georgia trucking",
      "georgia motor carrier",
      "georgia direct-negligence",
      "georgia direct negligence",
      "respondeat superior admission",
      "respondeat superior is admitted",
      "punitive-damages cap",
      "punitive damages cap",
      "punitive-damages standard and caps",
    ],
    phrasings: [
      "Georgia punitive damages clear and convincing evidence",
      "punitive damages limitation bifurcated trial",
      "employer direct negligence respondeat superior admission",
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
    id: "electronic-evidence-preservation",
    triggers: [
      "preservation notice", "litigation hold", "personal phone", "personal device",
      "employee-owned", "work-related messages", "text messages", "cloud backup",
      "possession custody control", "possession, custody, control",
    ],
    phrasings: [
      "spoliation text messages",
      "preservation personal device",
      "control employee phone",
      "litigation hold mobile data",
      "preservation work communications",
    ],
  },
  {
    id: "evidence-preservation-spoliation",
    // These name the LOSS, not the evidence. "cctv", "surveillance video",
    // "inspection records", "retention" and "authenticity" were triggers on
    // their own, so a premises-liability plan that listed inspection and
    // cleaning records among the evidence relevant to NOTICE activated
    // spoliation and resolved four New York cases into a Texas slip-and-fall
    // run — spending CourtListener identity calls the citation graph then had
    // none of. Nothing was destroyed in that matter; records were simply
    // relevant. "alteration" stays: it describes what happened to evidence.
    triggers: [
      "evidence preservation", "preserve evidence", "preservation-related", "spoliation",
      "loss of evidence", "alteration", "destruction of evidence", "failed to preserve",
      "adverse inference",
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
    ) || Boolean(concept.allOf?.every((phrase) => lower.includes(phrase)));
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
