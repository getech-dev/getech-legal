// Citations as a lawyer writes them, checked offline.
//
// The engine holds two different strings for the same authority and used to
// print the wrong one. A corpus row's `citation` column is a retrieval key; a
// footnote takes a citation. For New York the gap between them is total —
// "N.Y. RPP Law § 235-B" against "N.Y. Real Property Law § 235-b" — and a
// landlord-tenant lawyer reading the first would reasonably conclude we had
// invented it.
//
// The promises here are about REFUSING as much as about rendering. A wrong
// statute name and a wrong court are invisible to the reader in a way that an
// ugly-but-honest label is not, so every path that cannot do better must leave
// the string alone rather than improve it into something false.

import { group, heading, invariant, invariantTrue, note } from "./harness";
import {
  NY_LAW_KEYS,
  nyStoredCitationCandidate,
  nycStoredCitationCandidate,
  stateStatuteCitation,
} from "../../src/us-state-citation";
import { COURT_CITATION_COUNT, COURT_LABEL_COUNT, citedCourt } from "../../src/court-citation";
import type { LegalSource } from "../../src/types";

const statute = (citation: string, excerpt = ""): LegalSource =>
  ({
    id: "s1",
    provider: "openuslaw",
    jurisdiction: "us",
    type: "statute",
    title: "",
    citation,
    excerpt,
    url: "",
  }) as LegalSource;

export async function run(): Promise<void> {
  heading("Citation forms");

  group("New York consolidated laws");
  {
    invariant(
      "the act key expands to the law's official name",
      stateStatuteCitation(statute("N.Y. RPP Law § 235-B", "§ 235-b. Warranty of habitability. 1. In every"), "N.Y. RPP Law § 235-B"),
      "N.Y. Real Property Law § 235-b",
    );
    invariant(
      "RPAPL resolves to Real Property Actions & Proceedings",
      stateStatuteCitation(statute("N.Y. RPA Law § 711", "§ 711. Grounds where landlord-tenant"), "N.Y. RPA Law § 711"),
      "N.Y. Real Property Actions & Proceedings Law § 711",
    );
    invariant(
      "Multiple Dwelling Law, the other half of a housing matter",
      stateStatuteCitation(statute("N.Y. MDW Law § 78", "§ 78. Repairs."), "N.Y. MDW Law § 78"),
      "N.Y. Multiple Dwelling Law § 78",
    );

    // The corpus upper-cases a letter suffix as a normalisation. The statute's
    // own text is the authority on how it designates itself, and it disagrees.
    invariant(
      "the letter suffix is read from the statute's own text",
      stateStatuteCitation(statute("N.Y. RPP Law § 226-C", "§ 226-c. Notice of rent increase"), "N.Y. RPP Law § 226-C"),
      "N.Y. Real Property Law § 226-c",
    );
    // Measured: 7,558 of 8,543 New York sections with a trailing capital open
    // lower-case, but 100 genuinely open upper-case. A blanket rule is wrong a
    // hundred times, so a section that says it is upper-case stays upper-case.
    invariant(
      "a section that designates itself upper-case keeps it",
      stateStatuteCitation(statute("N.Y. CCA Law § 1809-A", "§ 1809-A. Procedures relating to corporations"), "N.Y. CCA Law § 1809-A"),
      "N.Y. CCA Law § 1809-A",
    );
    invariant(
      "with no text to read, the suffix falls to lower-case",
      stateStatuteCitation(statute("N.Y. RPP Law § 232-A"), "N.Y. RPP Law § 232-A"),
      "N.Y. Real Property Law § 232-a",
    );

    invariantTrue(
      "an unknown act key is left exactly as stored, never guessed",
      stateStatuteCitation(statute("N.Y. ZZZ Law § 1"), "N.Y. ZZZ Law § 1") === "N.Y. ZZZ Law § 1",
      "an invented long name is indistinguishable from a real one to the reader",
    );
    invariantTrue(
      "the table is the published index, not a handful of entries",
      Object.keys(NY_LAW_KEYS).length >= 88,
      `only ${Object.keys(NY_LAW_KEYS).length} consolidated laws mapped`,
    );
    invariant("CCA is absent from the table, so it must not render a name", NY_LAW_KEYS.CCA, undefined);
  }

  group("other states");
  {
    invariant(
      "Texas keeps its official code name and loses the corpus full stop",
      stateStatuteCitation(statute("Tex. Business & Commerce Code § 15.50."), "Tex. Business & Commerce Code § 15.50."),
      "Tex. Business & Commerce Code § 15.50",
    );
    invariantTrue(
      "Delaware is already the form Delaware lawyers write, so it is untouched",
      stateStatuteCitation(statute("6 Del. C. § 15-105"), "6 Del. C. § 15-105") === "6 Del. C. § 15-105",
      "changing a correct citation is a regression, not a fix",
    );
  }

  group("courts");
  {
    invariant("a state high court abbreviates", citedCourt("tex", "Texas Supreme Court"), "Tex.");
    invariant(
      "a district of an intermediate court keeps its district",
      citedCourt("txctapp12", "Texas Court of Appeals, 12th District (Tyler)"),
      "Tex. App.-Tyler",
    );
    invariant(
      "the NYC court where landlord-tenant is actually heard",
      citedCourt("nycivct", "Civil Court of the City of New York"),
      "N.Y. City Civ. Ct.",
    );
    invariant("Appellate Term, where a housing appeal goes", citedCourt("nyappterm"), "N.Y. App. Term.");

    // Both corrections are contradicted by CourtListener's own sibling entries,
    // which is why they are corrections rather than preferences.
    invariant("the Court of Appeals is N.Y., not the export's 'NY'", citedCourt("ny", "New York Court of Appeals"), "N.Y.");
    invariant("the Supreme Court is U.S., not the export's 'SCOTUS'", citedCourt("scotus"), "U.S.");

    // A scouted case is fetched by citation lookup, which reports the court's
    // NAME and no id. Keying on the id alone left the leading authority in a
    // memo — Park West Management Corp. v. Mitchell — reading "(New York Court
    // of Appeals 1979)" where the citation is "(N.Y. 1979)".
    invariant(
      "a court known only by name still abbreviates",
      citedCourt(undefined, "New York Court of Appeals"),
      "N.Y.",
    );
    invariant(
      "the label path honours the house-style correction too",
      citedCourt(undefined, "  New York   Court of Appeals  "),
      "N.Y.",
    );
    invariantTrue(
      "an ambiguous label is left alone rather than resolved by guesswork",
      citedCourt(undefined, "Franklin County Circuit Court") === "Franklin County Circuit Court",
      "the same name exists in several states and abbreviates differently in each",
    );
    invariantTrue(
      "the label table was generated alongside the id table",
      COURT_LABEL_COUNT >= 2_000,
      `only ${COURT_LABEL_COUNT} labels mapped`,
    );
    invariantTrue(
      "an unmapped court keeps its label rather than vanishing",
      citedCourt("no-such-court", "Court of the Exchequer") === "Court of the Exchequer",
      "a dropped court turns a complete citation into an incomplete one",
    );
    invariant("no id and no label yields nothing to print", citedCourt(undefined, "  "), undefined);
    invariantTrue(
      "the court table came from the bulk export, not from recollection",
      COURT_CITATION_COUNT >= 2_000,
      `only ${COURT_CITATION_COUNT} courts mapped`,
    );
  }

  // Rendering the right citation is worth nothing if the engine cannot FETCH the
  // provision when someone writes it that way. Measured on a Brooklyn holdover
  // matter, the scout named five governing provisions and resolved none, because
  // every lookup was an exact match against the corpus key.
  group("resolving a real New York citation");
  {
    invariant(
      "the warranty of habitability is reachable by its own citation",
      nyStoredCitationCandidate("N.Y. Real Property Law § 235-b"),
      "n.y. rpp law § 235-b",
    );
    invariant(
      "an ampersand and the word 'and' name the same statute",
      nyStoredCitationCandidate("N.Y. Real Property Actions and Proceedings Law § 711"),
      nyStoredCitationCandidate("N.Y. Real Property Actions & Proceedings Law § 711"),
    );
    invariant(
      "RPAPL 711, the provision every holdover proceeding turns on",
      nyStoredCitationCandidate("N.Y. Real Property Actions & Proceedings Law § 711"),
      "n.y. rpa law § 711",
    );
    invariant(
      "a missing full stop in the state prefix is tolerated",
      nyStoredCitationCandidate("NY Real Property Law § 235-b"),
      "n.y. rpp law § 235-b",
    );
    invariantTrue(
      "a Bluebook abbreviation is REFUSED rather than guessed at",
      nyStoredCitationCandidate("N.Y. Real Prop. Law § 235-b") === undefined,
      "a wrong reverse mapping would fetch a real provision of the wrong statute and cite it confidently",
    );
    invariantTrue(
      "an unknown law name resolves to nothing",
      nyStoredCitationCandidate("N.Y. Nonexistent Law § 1") === undefined,
    );
    invariantTrue(
      "a citation from another state is not treated as New York",
      nyStoredCitationCandidate("Tex. Business & Commerce Code § 15.50") === undefined,
    );
  }

  // In New York City a housing matter is half state statute and half city code:
  // the Rent Stabilization Law is Admin Code Title 26 Chapter 4 and the Housing
  // Maintenance Code is Title 27 Chapter 2. Nobody writes the corpus's form.
  group("New York City code");
  {
    invariant(
      "the abbreviation a brief uses",
      nycStoredCitationCandidate("NYC Admin. Code § 26-501"),
      "n.y.c. admin. code § 26-501",
    );
    invariant(
      "the long form an opinion uses",
      nycStoredCitationCandidate("Administrative Code of the City of New York § 27-2005"),
      "n.y.c. admin. code § 27-2005",
    );
    invariant(
      "the Rent Stabilization Law by the name housing practice gives it",
      nycStoredCitationCandidate("Rent Stabilization Law § 26-511"),
      "n.y.c. admin. code § 26-511",
    );
    invariant(
      "the Housing Maintenance Code likewise",
      nycStoredCitationCandidate("HMC § 27-2004"),
      "n.y.c. admin. code § 27-2004",
    );
    invariantTrue(
      "a section outside Title 26 is not accepted as the Rent Stabilization Law",
      nycStoredCitationCandidate("RSL § 1") === undefined,
      "the RSL is Title 26 Chapter 4; a bare number must not reach an unrelated provision",
    );
    invariantTrue(
      "a state citation is not swallowed by the city matcher",
      nycStoredCitationCandidate("N.Y. Real Property Law § 235-b") === undefined,
    );
  }

  note(
    "Bluebook Table T6 abbreviation of the New York law names (Real Prop. for Real Property) is deliberately not attempted: an unabbreviated name is right, a mis-abbreviated one is wrong and looks equally confident.",
  );
}
