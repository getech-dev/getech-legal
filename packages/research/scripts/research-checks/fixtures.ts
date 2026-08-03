// Evidence fixtures: a small, fixed set of real authorities, shaped exactly as
// the providers return them.
//
// They are real on purpose. A fabricated fixture would let a check pass against
// a citation format no repository actually emits, and the defects these checks
// exist to catch were all mismatches between assumed and actual formats.

import type { LegalSource } from "../../src/types";

// Longer than CourtListener's bounded search snippet: case fixtures represent
// a successfully deepened opinion, not metadata returned by search.
const TEXT = "x".repeat(1_000);

/** 11 U.S.C. § 365 — executory contracts and unexpired leases (govinfo). */
export const usStatute: LegalSource = {
  id: "gi-usc-11-365",
  provider: "govinfo",
  jurisdiction: "us",
  type: "statute",
  title: "Executory contracts and unexpired leases",
  citation: "11 U.S.C. § 365",
  url: "https://www.govinfo.gov/app/details/USCODE-2024-title11/USCODE-2024-title11-chap3-subchapIV-sec365",
  excerpt: TEXT,
};

/** A real US bankruptcy decision, as CourtListener shapes it. */
export const usCase: LegalSource = {
  id: "cl-crown-books",
  provider: "courtlistener",
  jurisdiction: "us",
  type: "case",
  title: "In re Crown Books Corp.",
  citation: "269 B.R. 12",
  court: "Bankruptcy Court, D. Delaware",
  date: "2001-10-15",
  url: "https://www.courtlistener.com/opinion/1/in-re-crown-books-corp/",
  excerpt: TEXT,
};

/** Insolvency Act 1986, s. 178 — disclaimer of onerous property. */
export const ukStatute: LegalSource = {
  id: "lg-ia1986-s178",
  provider: "legislation",
  jurisdiction: "uk",
  type: "statute",
  title: "Insolvency Act 1986",
  citation: "Insolvency Act 1986, s. 178",
  date: "1986",
  url: "https://www.legislation.gov.uk/ukpga/1986/45/section/178",
  excerpt: TEXT,
};

/** The GDPR, as EUR-Lex shapes it — the citation whose brackets broke matching. */
export const euRegulation: LegalSource = {
  id: "eu-32016r0679",
  provider: "eurlex",
  jurisdiction: "eu",
  type: "regulation",
  title:
    "Regulation (EU) 2016/679 of the European Parliament and of the Council on the protection of natural persons with regard to the processing of personal data",
  citation: "Regulation (EU) 2016/679",
  date: "2016-04-27",
  url: "https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX:32016R0679",
  excerpt: TEXT,
};

/** A real CJEU judgment with an ECLI. */
export const cjeuCase: LegalSource = {
  id: "eu-62018cj0311",
  provider: "eurlex",
  jurisdiction: "eu",
  type: "case",
  title: "Data Protection Commissioner v Facebook Ireland Limited and Maximillian Schrems",
  citation: "ECLI:EU:C:2020:559",
  date: "2020-07-16",
  url: "https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX:62018CJ0311",
  excerpt: TEXT,
};

/** 12 CFR part 1026 — Regulation Z, as eCFR shapes a part-level hit. */
export const usRegulationPart: LegalSource = {
  id: "ecfr-12-1026",
  provider: "ecfr",
  jurisdiction: "us",
  type: "regulation",
  title: "Truth in Lending (Regulation Z)",
  citation: "12 C.F.R. pt. 1026",
  url: "https://www.ecfr.gov/current/title-12/part-1026",
  excerpt: TEXT,
};

export const EVIDENCE: LegalSource[] = [
  usStatute,
  usCase,
  ukStatute,
  euRegulation,
  cjeuCase,
  usRegulationPart,
];

/** A finding, with the boilerplate filled in. */
export function finding(text: string, sourceIds: string[] = [usStatute.id]) {
  return { text, sourceIds, adverse: false };
}
