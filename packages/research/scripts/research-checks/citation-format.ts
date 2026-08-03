// Citation formatting, per citation system.
//
// These supersede a set of throwaway scripts that asserted `supra note n` for
// every repeat reference regardless of jurisdiction. That was wrong, and wrong in
// a way a reviewing lawyer spots on the first page: Bluebook Rule 4.2 says supra
// "should not be used to refer to cases; statutes; constitutions; legislative
// materials …; restatements; model codes; or regulations" — which is everything
// this engine retrieves. The old checks passed because they encoded the mistake.
//
// So each system is asserted on its own terms rather than against one house rule:
//   US    Bluebook — short form alone, no supra
//   CA    McGill   — supra note n, for cases and legislation alike
//   UK    OSCOLA   — bracketed back-reference (n 5), no supra, no comma
//   EU             — designation or case number, self-shortening

import { fullCite, segmentsToText, supraCite } from "../../src/citation";
import type { LegalSource } from "../../src/types";
import { group, heading, invariant, note } from "./harness";

const source = (over: Partial<LegalSource>): LegalSource => ({
  id: "x",
  provider: "courtlistener",
  jurisdiction: "us",
  type: "case",
  title: "Placeholder",
  url: "https://example.test",
  excerpt: "",
  ...over,
});

const usCase = source({
  jurisdiction: "us",
  type: "case",
  title: "In re Spicer Corp.",
  citation: "269 B.R. 12",
  court: "Bankruptcy Court, D. Delaware",
  date: "2001-10-15",
});
const usStatute = source({
  jurisdiction: "us",
  type: "statute",
  provider: "govinfo",
  title: "Executory contracts and unexpired leases",
  citation: "11 U.S.C. § 365(d)(4)",
});
const usRegulation = source({
  jurisdiction: "us",
  type: "regulation",
  provider: "ecfr",
  title: "Truth in Lending",
  citation: "12 C.F.R. § 1026.1",
});
const caCase = source({
  jurisdiction: "ca",
  provider: "canlii",
  type: "case",
  title: "R v Jordan",
  citation: "2016 SCC 27",
  date: "2016-07-08",
});
const caStatute = source({
  jurisdiction: "ca",
  provider: "justicelaws",
  type: "statute",
  title: "Bankruptcy and Insolvency Act",
  citation: "Bankruptcy and Insolvency Act, RSC 1985, c B-3, s 65.2",
});
const ukCase = source({
  jurisdiction: "uk",
  provider: "findcaselaw",
  type: "case",
  title: "Liberty v Secretary of State for the Home Department",
  citation: "[2023] EWCA Civ 926",
  date: "2023-07-28",
});
const euInstrument = source({
  jurisdiction: "eu",
  provider: "eurlex",
  type: "regulation",
  title: "Regulation (EU) 2016/679 of the European Parliament and of the Council",
  citation: "Regulation (EU) 2016/679, art. 13",
});

const short = (s: LegalSource, n = 3) => segmentsToText(supraCite(s, n));
const full = (s: LegalSource) => segmentsToText(fullCite(s));

export async function run(): Promise<void> {
  heading("Citation format — repeat references follow each system's own rule");
  group("citation-format");

  // US: Bluebook 4.2. The absence of supra is the point.
  invariant("US case repeat carries no supra", /supra/i.test(short(usCase)), false);
  invariant("US statute repeat carries no supra", /supra/i.test(short(usStatute)), false);
  invariant("US regulation repeat carries no supra", /supra/i.test(short(usRegulation)), false);
  note(`US case → ${short(usCase)}`);
  note(`US statute → ${short(usStatute)}`);
  note(`US regulation → ${short(usRegulation)}`);
  invariant("US statute shortens to its section", short(usStatute).startsWith("§"), true);
  invariant(
    "a US short form is genuinely shorter than the full citation",
    short(usCase).length < full(usCase).length,
    true,
  );

  // Canada: McGill does take supra, for cases and legislation alike.
  invariant("Canadian case repeat uses supra note", /supra note 3$/.test(short(caCase)), true);
  invariant("Canadian statute repeat uses supra note", /supra note 3$/.test(short(caStatute)), true);
  note(`CA case → ${short(caCase)}`);
  note(`CA statute → ${short(caStatute)}`);

  // UK: OSCOLA cross-references, no supra and no comma before the bracket.
  invariant("UK repeat uses the OSCOLA bracket form", /\(n 3\)$/.test(short(ukCase)), true);
  invariant("UK repeat carries no supra", /supra/i.test(short(ukCase)), false);
  invariant("UK repeat has no comma before the bracket", /,\s*\(n 3\)$/.test(short(ukCase)), false);
  note(`UK case → ${short(ukCase)}`);

  // EU: the designation identifies it; no supra.
  invariant("EU repeat carries no supra", /supra/i.test(short(euInstrument)), false);
  invariant("EU repeat keeps its designation", /Regulation \(EU\) 2016\/679/.test(short(euInstrument)), true);
  note(`EU instrument → ${short(euInstrument)}`);

  heading("Citation format — full citations still self-describe");
  group("citation-full");

  // Regressions guarded from earlier sessions: a neutral citation already encodes
  // its court and year, so appending them is wrong, not merely redundant.
  invariant(
    "a UK neutral citation is not followed by a parenthesised court and year",
    /\(Court of Appeal|\(\d{4}\)$/.test(full(ukCase)),
    false,
  );
  invariant(
    "a Canadian neutral citation is not followed by a parenthesised court and year",
    /\(Supreme Court/.test(full(caCase)),
    false,
  );
  invariant(
    "an EU long title is reduced to its designation and pinpoint",
    full(euInstrument).length < 80,
    true,
  );
  note(`UK full → ${full(ukCase)}`);
  note(`CA full → ${full(caCase)}`);
  note(`EU full → ${full(euInstrument)}`);
  note(`US full → ${full(usCase)}`);
}
