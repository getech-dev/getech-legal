// Does the engine work anywhere other than the two matters we benchmark?
//
// The suite tested Arizona and Birmingham. Everything else — New York, Texas,
// London, Wales, Scotland, Northern Ireland — classified correctly by accident
// and was pinned by nothing, so it could regress without anyone noticing. It
// then did: a forum preference written for Arizona returned 1 for every other
// state, and a title heuristic tagged Scottish judgments as English.
//
// Every CourtListener id asserted below was confirmed against the live API on
// 31 July 2026, including `arb` — which is the Arizona bankruptcy court, not an
// Arkansas one.

import {
  systemOf,
  engagedBy,
  defaultGoverningSystems,
  type LegalSystem,
} from "../../src/legal-system";
import {
  forumAuthorityBoost,
  providerAppliesToSystems,
  providerQuery,
  querySlotsForBudget,
  resolveUsForum,
  MIN_QUERIES_PER_SWEEP,
} from "../../src/engine";
import {
  SELECTABLE_JURISDICTIONS,
  impliedBy,
  withImpliedJurisdictions,
  type LegalSource,
} from "../../src/types";
import { group, heading, invariant, invariantTrue, note } from "./harness";

const uk = (o: Partial<LegalSource>): LegalSource =>
  ({
    id: "x",
    provider: "legislation",
    jurisdiction: "uk",
    type: "statute",
    title: "",
    url: "https://www.legislation.gov.uk/ukpga/1986/45/section/178",
    excerpt: "x",
    ...o,
  }) as LegalSource;

const us = (court: string): LegalSource =>
  ({
    id: "x",
    provider: "courtlistener",
    jurisdiction: "us",
    type: "case",
    title: "A v B",
    court,
    url: "https://www.courtlistener.com/opinion/1/a-v-b/",
    excerpt: "x",
  }) as LegalSource;

export async function run(): Promise<void> {
  heading("Jurisdiction coverage — London, Wales, Scotland, Northern Ireland");
  group("uk-nations");

  invariant(
    "London — an EWHC judgment is England & Wales",
    systemOf(uk({ provider: "findcaselaw", type: "case", title: "Acme Ltd v Beta Ltd", citation: "[2020] EWHC 1234 (Ch)" })).systems,
    ["uk-ew"],
  );
  invariant(
    "Manchester, England — an EWCA judgment is England & Wales",
    systemOf(uk({ provider: "findcaselaw", type: "case", title: "Northwest Ltd v Tenant", citation: "[2023] EWCA Civ 120" })).systems,
    ["uk-ew"],
  );
  invariant(
    "Wales — a Welsh SI served under the UK-wide slug is still England & Wales",
    systemOf(uk({ title: "The Education (Wales) Regulations 2020, reg. 4", url: "https://www.legislation.gov.uk/uksi/2020/1/regulation/4" })).systems,
    ["uk-ew"],
  );
  invariant(
    "Wales — an Act of Senedd Cymru is England & Wales for the courts",
    systemOf(uk({ title: "Curriculum and Assessment (Wales) Act 2021, s. 3", url: "https://www.legislation.gov.uk/asc/2021/1/section/3" })).systems,
    ["uk-ew"],
  );
  invariant(
    "Cardiff, Wales — a Welsh statutory instrument stays in the England & Wales system",
    systemOf(uk({ title: "The Renting Homes (Wales) Regulations 2022, reg. 8", url: "https://www.legislation.gov.uk/wsi/2022/1/regulation/8" })).systems,
    ["uk-ew"],
  );
  invariant(
    "Scotland — a Court of Session judgment",
    systemOf(uk({ provider: "findcaselaw", type: "case", title: "Macleod v Gordon", citation: "[2019] CSOH 41" })).systems,
    ["uk-sc"],
  );
  invariant(
    "Edinburgh, Scotland — an Act of the Scottish Parliament is Scottish",
    systemOf(uk({ title: "Housing (Scotland) Act 2014, s. 1", url: "https://www.legislation.gov.uk/asp/2014/14/section/1" })).systems,
    ["uk-sc"],
  );
  invariant(
    "Northern Ireland — the NI Order",
    systemOf(uk({ title: "The Insolvency (Northern Ireland) Order 1989, art. 152", url: "https://www.legislation.gov.uk/nisi/1989/2405/article/152" })).systems,
    ["uk-ni"],
  );
  invariant(
    "Northern Ireland — an official Judiciary NI judgment",
    systemOf(uk({
      provider: "judiciaryni",
      type: "case",
      title: "In the matter of a bankrupt",
      citation: "[2026] NICh 1",
    })).systems,
    ["uk-ni"],
  );
  invariant(
    "Belfast, Northern Ireland — an Act of the Northern Ireland Assembly is NI",
    systemOf(uk({ title: "Private Tenancies Act (Northern Ireland) 2022, s. 1", url: "https://www.legislation.gov.uk/nia/2022/20/section/1" })).systems,
    ["uk-ni"],
  );

  // ── The two regressions this file was written after. ─────────────────────
  group("England is not a magic word");

  const bankOfEngland = uk({
    provider: "scotcourts",
    type: "case",
    title: "Bank of England v Macleod",
    citation: "[2019] CSOH 41",
    court: "Court of Session",
  });
  invariant(
    "a Scottish judgment with 'Bank of England' in the party name stays Scottish",
    systemOf(bankOfEngland).systems,
    ["uk-sc"],
  );
  invariantTrue(
    "…so it survives a Scottish matter",
    engagedBy(systemOf(bankOfEngland), ["uk-sc"]),
    "a Court of Session judgment was dropped from a Scottish matter",
  );
  invariantTrue(
    "…and does not leak into an English one",
    engagedBy(systemOf(bankOfEngland), ["uk-ew"]) === false,
    "a Court of Session judgment was offered as English authority",
  );
  invariant(
    "a CSIH judgment with England in both party names stays Scottish",
    systemOf(uk({ provider: "findcaselaw", type: "case", title: "Royal Bank of Scotland v Bank of England", citation: "[2019] CSIH 12" })).systems,
    ["uk-sc"],
  );

  const declared = uk({
    title: "Housing Act 2004, s. 212 — Application to England and Wales",
    citation: "Housing Act 2004, s. 212",
    extent: "E+W+S+N.I.",
  });
  invariant(
    "a DECLARED extent outranks the words England and Wales in a marginal note",
    systemOf(declared).basis,
    "declared",
  );
  invariantTrue(
    "…so the provision still answers a Northern Ireland matter",
    engagedBy(systemOf(declared), ["uk-ni"]),
    "an inference overruled the legislature's own statement of extent",
  );
  invariant(
    "an England-only instrument with no declared extent is still England & Wales",
    systemOf(uk({ title: "The Building Safety (England) Regulations 2023, reg. 2", url: "https://www.legislation.gov.uk/uksi/2023/1/regulation/2" })).systems,
    ["uk-ew"],
  );

  // Europe is carried, not chosen. The Convention is UK law via the Human Rights
  // Act 1998, so a lawyer who ticks "UK" for a UK matter must not have to also
  // know that Strasbourg is in play — that knowledge is what the tool supplies.
  // These pin the resolution itself; the engine below still searches exactly the
  // set it is handed, which is why the expansion happens at the API boundary.
  heading("Scope — Europe rides with the United Kingdom");
  group("implied-scope");

  invariant(
    "a UK selection carries Europe",
    withImpliedJurisdictions(["uk"]),
    ["uk", "eu"],
  );
  invariant(
    "a US selection does not",
    withImpliedJurisdictions(["us"]),
    ["us"],
  );
  invariant(
    "Europe is never offered as a choice of its own",
    SELECTABLE_JURISDICTIONS.includes("eu"),
    false,
  );
  invariant(
    "…and the picker can still say what brings it in",
    impliedBy("eu"),
    "uk",
  );
  const UK_DEFAULT: LegalSystem[] = ["uk-wide", "uk-ew", "uk-sc", "uk-ni", "echr"];

  invariantTrue(
    "a Strasbourg judgment is engaged law on a UK run, not foreign noise",
    engagedBy({ systems: ["echr"], basis: "inferred", signal: "provider" }, UK_DEFAULT),
    "a UK run would search HUDOC and then discard what it found",
  );
  invariant(
    "Strasbourg is searched on every UK matter",
    providerAppliesToSystems("hudoc", UK_DEFAULT),
    true,
  );
  // The UK left the Union. EU-derived legislation that still binds is published
  // as UK law on legislation.gov.uk, which this engine already searches under
  // licence, so EUR-Lex earns its sweep only when a plan says EU law governs.
  invariant(
    "EUR-Lex is not searched on an ordinary UK matter",
    providerAppliesToSystems("eurlex", UK_DEFAULT),
    false,
  );
  invariant(
    "…but a plan naming EU law opens it",
    providerAppliesToSystems("eurlex", ["uk-ew", "eu"]),
    true,
  );
  // The no-plan path. `providerAppliesToSystems` fails open on an empty list, so
  // a UK run that never produced a plan used to reach EUR-Lex. Failing open is
  // right as a way of not filtering law away and wrong as a way of adding
  // another system's law; `defaultGoverningSystems` is what closes that gap.
  invariant(
    "an unplanned UK run engages the UK systems and Strasbourg",
    defaultGoverningSystems(withImpliedJurisdictions(["uk"])),
    UK_DEFAULT,
  );
  invariant(
    "…so an unplanned UK run still does not reach EUR-Lex",
    providerAppliesToSystems(
      "eurlex",
      defaultGoverningSystems(withImpliedJurisdictions(["uk"])),
    ),
    false,
  );
  invariant(
    "…and an unplanned US run is unaffected",
    defaultGoverningSystems(withImpliedJurisdictions(["us"])),
    ["us-fed", "us-state"],
  );
  // The narrowing must bite only on a bucket that came along. A question whose
  // subject IS European law has to reach EUR-Lex, or the `eu` scope answers
  // nothing — which is how this was caught: four EU recall checks went red.
  invariant(
    "a scope that is European law in its own right still engages the EU",
    defaultGoverningSystems(["eu"]),
    ["eu", "echr"],
  );
  invariant(
    "…so EUR-Lex is searched for it",
    providerAppliesToSystems("eurlex", defaultGoverningSystems(["eu"])),
    true,
  );

  heading("Jurisdiction coverage — New York, Texas, Arizona");
  group("us-forums");

  invariant("New York resolves to the Second Circuit", resolveUsForum("S.D.N.Y.")?.circuit, "ca2");
  invariant("Texas resolves to the Fifth Circuit", resolveUsForum("W.D. Tex.")?.circuit, "ca5");
  invariant("Arizona resolves to the Ninth Circuit", resolveUsForum("D. Ariz.")?.circuit, "ca9");
  invariant("California resolves to the Ninth Circuit", resolveUsForum("C.D. Cal.")?.circuit, "ca9");
  invariant("Florida resolves to the Eleventh Circuit", resolveUsForum("S.D. Fla.")?.circuit, "ca11");
  invariant("Illinois resolves to the Seventh Circuit", resolveUsForum("N.D. Ill.")?.circuit, "ca7");
  invariant("Delaware resolves to the Third Circuit", resolveUsForum("D. Del.")?.circuit, "ca3");
  invariant("Washington DC resolves to the DC Circuit", resolveUsForum("D.D.C.")?.circuit, "cadc");
  invariant("a bare circuit name resolves too", resolveUsForum("Second Circuit")?.circuit, "ca2");
  invariant("a forum naming nowhere resolves to nothing", resolveUsForum("the commercial court"), null);

  // Ranked the way precedent binds, in every forum rather than one.
  const ladder: [string, string, number][] = [
    ["D. Ariz.", "Supreme Court of the United States", 1.5],
    ["D. Ariz.", "Court of Appeals for the Ninth Circuit", 1.4],
    ["D. Ariz.", "United States Bankruptcy Appellate Panel for the Ninth Circuit", 1.32],
    ["D. Ariz.", "United States Bankruptcy Court, D. Arizona", 1.25],
    ["D. Ariz.", "Court of Appeals for the Second Circuit", 1],
    ["S.D.N.Y.", "Court of Appeals for the Second Circuit", 1.4],
    ["S.D.N.Y.", "United States Bankruptcy Court, S.D. New York", 1.25],
    ["S.D.N.Y.", "Court of Appeals for the Ninth Circuit", 1],
    ["W.D. Tex.", "Court of Appeals for the Fifth Circuit", 1.4],
    ["W.D. Tex.", "United States Bankruptcy Court, W.D. Texas", 1.25],
    ["W.D. Tex.", "Court of Appeals for the Ninth Circuit", 1],
  ];
  for (const [forum, court, want] of ladder) {
    invariant(`${forum} · ${court}`, forumAuthorityBoost(us(court), forum), want);
  }
  invariantTrue(
    "the controlling circuit outranks a sister circuit everywhere",
    ["D. Ariz.", "S.D.N.Y.", "W.D. Tex."].every((forum) => {
      const own = CIRCUIT_FOR[forum];
      return forumAuthorityBoost(us(own), forum) > forumAuthorityBoost(us("Court of Appeals for the Third Circuit"), forum);
    }),
    "a sister circuit ranked level with the controlling one",
  );

  // Codex caught this one. The panels are federal courts, and both spellings
  // are real — CourtListener names bap9 "United States Bankruptcy Appellate
  // Panel for the Ninth Circuit" and bap1 "Bankruptcy Appellate Panel of the
  // First Circuit". Neither matched CIRCUIT or US_FEDERAL_COURT, so both were
  // classified `us-state` and then DELETED by the governing-system filter — on
  // a federal matter, in a run that had just spent a query slot searching for
  // them by court id and a ranking rule promoting them. Searched, boosted,
  // discarded.
  group("us-federal-courts");
  for (const court of [
    "United States Bankruptcy Appellate Panel for the Ninth Circuit",
    "Bankruptcy Appellate Panel of the First Circuit",
    "Supreme Court of the United States",
    "United States Court of International Trade",
    "United States Bankruptcy Court, S.D. New York",
  ]) {
    invariant(`federal: ${court}`, systemOf(us(court)).systems, ["us-fed"]);
  }
  invariantTrue(
    "a panel we search for and rank is not then filtered out of its own matter",
    engagedBy(systemOf(us("United States Bankruptcy Appellate Panel for the Ninth Circuit")), ["us-fed"]),
    "the BAP was searched by court id, boosted to 1.32, and then discarded as state law",
  );
  invariant(
    "a state court is still a state court",
    systemOf(us("Court of Criminal Appeals of Texas")).systems,
    ["us-state"],
  );

  group("us-court-filter");
  const unit = { issueId: "issue-1", question: "q", query: "unexpired lease" };
  invariantTrue(
    "New York searches the Second Circuit hierarchy",
    providerQuery("courtlistener", unit, "S.D.N.Y.").includes("court_id:ca2") &&
      providerQuery("courtlistener", unit, "S.D.N.Y.").includes("court_id:nysb"),
    providerQuery("courtlistener", unit, "S.D.N.Y."),
  );
  invariantTrue(
    "Texas searches the Fifth Circuit hierarchy",
    providerQuery("courtlistener", unit, "W.D. Tex.").includes("court_id:ca5") &&
      providerQuery("courtlistener", unit, "W.D. Tex.").includes("court_id:txwb"),
    providerQuery("courtlistener", unit, "W.D. Tex."),
  );
  invariantTrue(
    "Arizona searches the Ninth Circuit hierarchy, including its BAP",
    ["ca9", "bap9", "azd", "arb", "scotus"].every((id) =>
      providerQuery("courtlistener", unit, "D. Ariz.").includes(`court_id:${id}`),
    ),
    providerQuery("courtlistener", unit, "D. Ariz."),
  );
  invariant(
    "a circuit with no BAP does not invent one",
    providerQuery("courtlistener", unit, "W.D. Tex.").includes("bap"),
    false,
  );
  invariant(
    "the matter-level query stays broad, so persuasive authority survives",
    providerQuery("courtlistener", { ...unit, issueId: "issue-context" }, "D. Ariz."),
    unit.query,
  );
  invariant(
    "a non-US repository is never given a court filter",
    providerQuery("legislation", unit, "D. Ariz."),
    unit.query,
  );
  invariantTrue(
    "a California state-law matter searches only California appellate courts",
    ["cal", "calctapp"].every((id) =>
      providerQuery("courtlistener", unit, "California", ["us-state"]).includes(`court_id:${id}`),
    ) && !providerQuery("courtlistener", unit, "California", ["us-state"]).includes("court_id:ca9"),
    providerQuery("courtlistener", unit, "California", ["us-state"]),
  );
  note(providerQuery("courtlistener", unit, "S.D.N.Y."));

  heading("The budget may narrow a sweep — never silence one");
  group("budget-floor");
  for (const [targeted, sweeps] of [[0, 3], [8, 8], [20, 8], [24, 8], [40, 8]] as const) {
    invariantTrue(
      `targeted=${targeted} sweeps=${sweeps} still issues queries`,
      querySlotsForBudget(targeted, sweeps) >= MIN_QUERIES_PER_SWEEP,
      `got ${querySlotsForBudget(targeted, sweeps)} — a starved sweep reports empty, and empty reads as "there is no such law"`,
    );
  }
  invariant("a run with no active sweeps asks for nothing", querySlotsForBudget(0, 0), 0);
}

const CIRCUIT_FOR: Record<string, string> = {
  "D. Ariz.": "Court of Appeals for the Ninth Circuit",
  "S.D.N.Y.": "Court of Appeals for the Second Circuit",
  "W.D. Tex.": "Court of Appeals for the Fifth Circuit",
};
