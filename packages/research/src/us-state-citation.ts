// Turning a corpus row's storage label into the citation a lawyer writes.
//
// THE MISTAKE THIS UNDOES. Open US Law stores a `citation` column so a lookup
// can find a row. The memo footnote was printing that column verbatim, which
// treats a filing key as a citation. They were never the same string.
//
// For Texas the difference is small — a stray full stop — because the corpus
// happens to store the code's official name. For New York it is not small at
// all. The corpus stores the New York Senate's three-letter act key, so the
// footnote read "N.Y. RPP Law § 235-B". No court, brief, or practitioner writes
// that. The provision is Real Property Law § 235-b, the warranty of
// habitability, and a landlord-tenant lawyer reading "RPP" in a footnote would
// reasonably conclude the citation was invented.
//
// WHAT THIS MODULE WILL NOT DO. It will not guess. An act key absent from the
// verified table below renders exactly as stored, because a plausible-looking
// wrong statute name is worse than an ugly right one: the reader can see that
// "N.Y. XYZ Law" is a label, and cannot see that an invented long name is
// wrong. Every mapping here was read from the publisher's own index, not
// recalled — the source and date are recorded above the table.

import type { LegalSource } from "./types";

/**
 * New York's consolidated laws, key to official name.
 *
 * Source: the New York State Senate's index of the Consolidated Laws,
 * https://www.nysenate.gov/legislation/laws/CONSOLIDATED, read 31 August 2026.
 * The Senate is the publisher of the text this corpus ingests (rows carry
 * `source_url` values on nysenate.gov), so its naming is the naming the stored
 * key actually abbreviates.
 *
 * Names are the FULL official names rather than Bluebook Table T6
 * abbreviations. "N.Y. Real Property Law § 235-b" is correct, complete and
 * checkable against the source above; "N.Y. Real Prop. Law" would be the more
 * polished form, and abbreviating 90 names correctly is a separate exercise
 * against T6 that has not been done. An unabbreviated citation is right. A
 * mis-abbreviated one is wrong, and looks just as confident.
 */
const NY_CONSOLIDATED_LAWS: Record<string, string> = {
  ABC: "Alcoholic Beverage Control",
  ABP: "Abandoned Property",
  ACA: "Arts and Cultural Affairs",
  ACG: "Alternative County Government",
  AGM: "Agriculture & Markets",
  BNK: "Banking",
  BSC: "Business Corporation",
  BVO: "Benevolent Orders",
  CAL: "Canal",
  CAN: "Cannabis",
  CCO: "Cooperative Corporations",
  CNT: "County",
  COM: "Economic Development",
  COR: "Correction",
  CPL: "Criminal Procedure",
  CVP: "Civil Practice Law & Rules",
  CVR: "Civil Rights",
  CVS: "Civil Service",
  DCD: "Debtor & Creditor",
  DOM: "Domestic Relations",
  EDN: "Education",
  EDP: "Eminent Domain Procedure",
  ELD: "Elder",
  ELN: "Election",
  EML: "Employers' Liability",
  ENG: "Energy",
  ENV: "Environmental Conservation",
  EPT: "Estates, Powers & Trusts",
  EXC: "Executive",
  FIS: "Financial Services",
  GAS: "General Associations",
  GBS: "General Business",
  GCN: "General Construction",
  GCT: "General City",
  GMU: "General Municipal",
  GOB: "General Obligations",
  HAY: "Highway",
  IND: "Indian",
  ISC: "Insurance",
  JUD: "Judiciary",
  LAB: "Labor",
  LEG: "Legislative",
  LFN: "Local Finance",
  LIE: "Lien",
  LLC: "Limited Liability Company",
  MDW: "Multiple Dwelling",
  MHA: "Municipal Housing Authorities",
  MHR: "Municipal Home Rule",
  MHY: "Mental Hygiene",
  MIL: "Military",
  MRE: "Multiple Residence",
  NAV: "Navigation",
  NPC: "Not-for-Profit Corporation",
  PAR: "Parks, Recreation and Historic Preservation",
  PBA: "Public Authorities",
  PBB: "Public Buildings",
  PBG: "Public Housing",
  PBH: "Public Health",
  PBL: "Public Lands",
  PBO: "Public Officers",
  PBS: "Public Service",
  PEN: "Penal",
  PEP: "Personal Property",
  PML: "Racing, Pari-Mutuel Wagering and Breeding",
  PPD: "New York State Printing and Public Documents",
  PTR: "Partnership",
  PVH: "Private Housing Finance",
  RAT: "Rapid Transit",
  RCO: "Religious Corporations",
  REL: "Rural Electric Cooperative",
  RPA: "Real Property Actions & Proceedings",
  RPP: "Real Property",
  RPT: "Real Property Tax",
  RRD: "Railroad",
  RSS: "Retirement & Social Security",
  SAP: "State Administrative Procedure Act",
  SCC: "Second Class Cities",
  SLG: "Statute of Local Governments",
  SOS: "Social Services",
  STF: "State Finance",
  STL: "State",
  STT: "State Technology",
  SWC: "Soil & Water Conservation Districts",
  TAX: "Tax",
  TCP: "Transportation Corporations",
  TRA: "Transportation",
  TWN: "Town",
  UCC: "Uniform Commercial Code",
  VAT: "Vehicle & Traffic",
  VAW: "Volunteer Ambulance Workers' Benefit",
  VET: "Veterans' Services",
  VIL: "Village",
  VOL: "Volunteer Firefighters' Benefit",
  WKC: "Workers' Compensation",
};

/** "N.Y. RPP Law § 235-B" — the storage form this module translates. */
const NY_STORED = /^N\.Y\.\s+([A-Z]{2,4})\s+Law\s+(§+\s*\S.*)$/;

/**
 * The section designation as the STATUTE ITSELF writes it.
 *
 * The corpus upper-cases a section's letter suffix — "235-B" — as a
 * normalisation, and New York's statutes almost always write it lower —
 * "§ 235-b". Almost, not always: measured across the 8,543 New York sections
 * carrying a trailing capital, 7,558 open with the lower-case form and 100 with
 * the stored upper-case one (§ 1809-A of the City Court Act among them).
 *
 * So the case is READ rather than ruled on. Each section's text opens by naming
 * itself, and that self-designation is the law's own answer to a question a
 * blanket rule would get wrong a hundred times.
 */
function designatedSection(source: LegalSource, stored: string): string {
  const number = /§+\s*(\S+?)\.?$/.exec(stored)?.[1];
  if (!number) return stored;

  const opening = source.excerpt.trimStart().slice(0, 80);
  const self = new RegExp(`§\\s*(${number.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")})\\b`, "i").exec(opening);
  const designated = self?.[1] ?? number.toLowerCase();
  return stored.replace(number, designated);
}

/**
 * A state statute as it should appear in a footnote.
 *
 * Returns the stored citation unchanged whenever it cannot do better, which
 * covers Delaware ("6 Del. C. § 15-105" is already the form Delaware lawyers
 * write) and any state whose codes are not in a verified table.
 */
export function stateStatuteCitation(source: LegalSource, stored: string): string {
  // A trailing full stop belongs to the corpus's section heading, not to the
  // citation. "§ 15.50." reads as a sentence that lost its sentence.
  const trimmed = stored.trim().replace(/\.\s*$/, "");

  const ny = NY_STORED.exec(trimmed);
  if (ny) {
    const name = NY_CONSOLIDATED_LAWS[ny[1]];
    // An unknown key stays a key. See the header: a guessed name is invisible.
    if (!name) return trimmed;
    return `N.Y. ${name} Law ${designatedSection(source, ny[2])}`;
  }

  return trimmed;
}

/** Exposed for the invariant that proves the table is real, not for callers. */
export const NY_LAW_KEYS = NY_CONSOLIDATED_LAWS;

/**
 * The other direction: a real citation, back to the key the corpus stores.
 *
 * FIXING THE OUTPUT ALONE WAS HALF A FIX, and the missing half was the more
 * damaging one. Rendering "N.Y. Real Property Law § 235-b" in a footnote is
 * worth nothing if the engine cannot FETCH § 235-b when the scout names it —
 * and it could not. The scout proposed five governing New York provisions on a
 * Brooklyn holdover matter and resolved none of them, because every lookup was
 * an exact match against "N.Y. RPP Law § 235-B" and nobody outside this
 * database writes that. The sweep then supplied neighbours: § 235-d, harassment,
 * in place of § 235-b, the warranty of habitability.
 *
 * Matching is on the official name only. No Bluebook abbreviation ("Real Prop.")
 * and no practitioner acronym ("RPL", "RPAPL") is accepted, because inventing
 * the abbreviation table is the very guess this module refuses to make — and a
 * WRONG reverse mapping is worse than a failed one: it would fetch a real
 * provision of the wrong statute and cite it with confidence. The scout is
 * instructed to give the full official name instead.
 */
const NY_NAME_TO_KEY: Map<string, string> = new Map(
  Object.entries(NY_CONSOLIDATED_LAWS).map(([key, name]) => [normalisedLawName(name), key]),
);

/** "Real Property Actions & Proceedings" and "…and Proceedings" are one name. */
function normalisedLawName(name: string): string {
  return name
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[.,'’]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** "N.Y. Real Property Law § 235-b" → "n.y. rpp law § 235-b", or nothing. */
export function nyStoredCitationCandidate(citation: string): string | undefined {
  const match = /^\s*n\.?\s*y\.?\s+(.+?)\s+law\s+(§+\s*\S+)\s*$/i.exec(citation);
  if (!match) return undefined;
  const key = NY_NAME_TO_KEY.get(normalisedLawName(match[1]));
  return key ? `n.y. ${key.toLowerCase()} law ${match[2].toLowerCase().replace(/\s+/g, " ")}` : undefined;
}

/**
 * New York City's own law, whatever the writer called it.
 *
 * The corpus stores "N.Y.C. Admin. Code § 26-501". Nobody writes it only that
 * way: a brief says "NYC Admin. Code", an opinion says "Administrative Code of
 * the City of New York", a treatise says "New York City Administrative Code",
 * and a housing practitioner says "RSL § 26-501" because Title 26 Chapter 4 IS
 * the Rent Stabilization Law. The section number is the same in every one of
 * them, and the Admin Code's numbering carries its own title (26-501 is
 * Title 26), so the variants collapse onto one stored citation without guessing.
 *
 * The state-prefix fallback cannot help here and would be wrong if it did:
 * "NYC" and "New York" are not the "n.y." token that fallback keys on, and a
 * city provision is not reachable by a state prefix.
 */
const NYC_CORPORA: { pattern: RegExp; stored: string }[] = [
  {
    pattern:
      /^\s*(?:n\.?\s*y\.?\s*c\.?|new\s+york\s+city)?\s*(?:administrative|admin\.?)\s+code\s+(?:of\s+the\s+city\s+of\s+new\s+york\s+)?(?:§+\s*)?([0-9][0-9A-Za-z.\-]*)\s*$/i,
    stored: "n.y.c. admin. code",
  },
  {
    // "Administrative Code of the City of New York § 27-2005" — the long form
    // an opinion uses, where the city's name follows the code's.
    pattern: /^\s*administrative\s+code\s+of\s+the\s+city\s+of\s+new\s+york\s+(?:§+\s*)?([0-9][0-9A-Za-z.\-]*)\s*$/i,
    stored: "n.y.c. admin. code",
  },
  {
    // The Rent Stabilization Law IS Admin Code Title 26 Chapter 4, and housing
    // practice cites it by that name. Accepted only for section numbers in the
    // 26- range, so "RSL § 1" cannot reach an unrelated provision.
    pattern: /^\s*(?:n\.?\s*y\.?\s*c\.?\s+)?(?:rent\s+stabilization\s+law|rsl)\s+(?:§+\s*)?(26-[0-9A-Za-z.\-]*)\s*$/i,
    stored: "n.y.c. admin. code",
  },
  {
    // The Housing Maintenance Code is Admin Code Title 27 Chapter 2, likewise.
    pattern: /^\s*(?:n\.?\s*y\.?\s*c\.?\s+)?(?:housing\s+maintenance\s+code|hmc)\s+(?:§+\s*)?(27-[0-9A-Za-z.\-]*)\s*$/i,
    stored: "n.y.c. admin. code",
  },
  {
    pattern: /^\s*(?:n\.?\s*y\.?\s*c\.?|new\s+york\s+city)\s+charter\s+(?:§+\s*)?([0-9][0-9A-Za-z.\-]*)\s*$/i,
    stored: "n.y.c. charter",
  },
];

/** "NYC Admin. Code § 26-501" → "n.y.c. admin. code § 26-501", or nothing. */
export function nycStoredCitationCandidate(citation: string): string | undefined {
  for (const { pattern, stored } of NYC_CORPORA) {
    const match = pattern.exec(citation);
    if (match) return `${stored} § ${match[1].toLowerCase()}`;
  }
  return undefined;
}
