// The targeted lane, the load budget, and the receipt that binds them.
//
// The measurement these exist to overturn: a Phoenix Chapter 11 matter, phrased
// the way a client describes it, retrieved 90 sources and 11 U.S.C. § 365 — the
// governing provision — was not among any of them. The manifest records that as
// a knownFailure. This file is where it stops being one.

import {
  allocateIssueQueries,
  authoritiesForConcepts,
  forumAuthorityBoost,
  gatherEvidence,
  hasCompleteIssueCoverage,
  PROVIDER_SEARCH_BUDGET,
  querySlotsForBudget,
  querySlotsForRun,
  MIN_QUERIES_PER_SWEEP,
  providerQuery,
  providerAppliesToSystems,
  selectEvidenceForSynthesis,
  sourceRespondsToIssue,
} from "../../src/engine";
import { fetchNamedAuthorities } from "../../src/targeted";
import { fetchUsCodeSection } from "../../src/providers/govinfo";
import { fetchUkProvision } from "../../src/providers/legislation";
import { keepEvidence, takeEvidence, resetEvidenceCache } from "../../src/evidence-cache";
import { validateAlignmentPlan } from "../../src/alignment/validate";
import type { NamedAuthority } from "../../src/alignment/types";
import { expandQuery } from "../../src/expand";
import { EVIDENCE } from "./fixtures";
import { group, heading, invariant, invariantTrue, note, observed } from "./harness";

const S365: NamedAuthority = {
  citation: "11 U.S.C. § 365",
  kind: "us-code",
  title: "11",
  provision: "365",
};
const S178: NamedAuthority = {
  citation: "Insolvency Act 1986, s. 178",
  kind: "uk-legislation",
  instrument: "Insolvency Act 1986",
  provision: "178",
};

/** A minimal plan the validator will accept, so its rules can be exercised. */
function plan(overrides: Record<string, unknown>) {
  return validateAlignmentPlan({
    understanding: "A tenant in Chapter 11 holds an unexpired lease.",
    jurisdictions: ["us"],
    clientPerspective: "landlord",
    proceduralPosture: "pre-action",
    asOfDate: "2026-07-31",
    outputMode: "advisory",
    suppliedFacts: [],
    assumptions: [],
    proposedIssues: [{ id: "i1", question: "May the debtor reject the lease", material: true, rationale: "core" }],
    exclusions: [],
    ambiguities: [],
    recommendation: "proceed",
    ...overrides,
  });
}

export async function run(): Promise<void> {
  heading("Alignment contract — the plan can finally say which law governs");
  group("contract");

  invariant(
    "a governing system outside the selected buckets is dropped",
    plan({ jurisdictions: ["us"], governingSystems: ["us-fed", "uk-ew"] }).governingSystems,
    ["us-fed"],
  );
  // The UK bucket carries Europe with it, and the two halves of Europe are not
  // equal here. `echr` joins the fallback because the Convention is UK law — if
  // it did not, every HUDOC result would come back tagged as a system the plan
  // does not engage, searched and then discarded as foreign. `eu` stays out: the
  // UK left the Union, so engaging EU law by default would weight Brussels
  // material as governing on matters with no EU dimension.
  invariant(
    "naming none engages the UK systems and Strasbourg, and not the EU",
    plan({ jurisdictions: ["uk"], governingSystems: [] }).governingSystems,
    ["uk-wide", "uk-ew", "uk-sc", "uk-ni", "echr"],
  );
  invariant(
    "…but a plan may still name EU law as governing, which is what opens EUR-Lex",
    plan({ jurisdictions: ["uk"], governingSystems: ["eu"] }).governingSystems,
    ["eu"],
  );
  invariant(
    "a resolvable US Code citation survives validation",
    plan({ namedAuthorities: [S365] }).namedAuthorities.length,
    1,
  );
  invariant(
    "a citation with no provision is dropped, not carried as a row that never resolves",
    plan({ namedAuthorities: [{ citation: "the Bankruptcy Code", kind: "us-code", title: "11" }] })
      .namedAuthorities.length,
    0,
  );
  invariant(
    "a case is not a targetable authority",
    plan({ namedAuthorities: [{ citation: "Donoghue v Stevenson", kind: "other" }] })
      .namedAuthorities.length,
    0,
  );

  heading("Provider-load budget");
  group("budget");
  invariant("the ceiling is declared, not implicit", PROVIDER_SEARCH_BUDGET, 24);
  invariant(
    "the reviewed damages concept resolves to the companion Bankruptcy Code provision",
    authoritiesForConcepts(expandQuery("What is the landlord's rejection-damages calculation and cap?").concepts).map((authority) => authority.citation),
    // The SECTION, not the subsection. The lane fetches whole sections, so
    // citing § 502(b)(6) here would report a resolved authority the run never
    // held — see authoritiesForConcepts.
    ["11 U.S.C. § 502"],
  );
  invariant(
    "the reviewed NI avoidance concept resolves to the governing Order provisions",
    authoritiesForConcepts(expandQuery("Northern Ireland transactions at an undervalue and wrongful trading").concepts).map((authority) => authority.citation),
    [
      "Insolvency Act 1986, s. 238",
      "Insolvency Act 1986, s. 214",
      "Insolvency (Northern Ireland) Order 1989, art. 202",
      "Insolvency (Northern Ireland) Order 1989, art. 178",
    ],
  );
  // Was: querySlotsForBudget(24, 3) === 0. That is the behaviour, not the
  // requirement — a spent budget silenced every sweep, and a sweep that issues
  // no queries reports `empty`, which the interface renders as "the
  // repositories held no authority on this question". The budget narrows a
  // sweep; it must never silence one. See MIN_QUERIES_PER_SWEEP.
  invariant("a spent budget still leaves the floor", querySlotsForBudget(24, 3), MIN_QUERIES_PER_SWEEP);
  invariant("…and so does an overspent one", querySlotsForBudget(99, 3), MIN_QUERIES_PER_SWEEP);
  invariant("direct fetches cannot starve any confirmed issue", querySlotsForRun(8, 3, 6), 6);
  const allocated = allocateIssueQueries(
    [
      { id: "one", question: "First issue" },
      { id: "two", question: "Second issue" },
      { id: "three", question: "Third issue" },
    ],
    3,
  );
  invariant(
    "every issue gets its first query before any issue gets a second",
    allocated.map((unit) => unit.issueId),
    ["one", "two", "three"],
  );
  const selected = selectEvidenceForSynthesis(
    EVIDENCE,
    [
      { issueId: "one", question: "one", queries: [], sourceIds: [EVIDENCE[0].id], usableSourceIds: [EVIDENCE[0].id], status: "covered" },
      { issueId: "two", question: "two", queries: [], sourceIds: [EVIDENCE[1].id], usableSourceIds: [EVIDENCE[1].id], status: "covered" },
    ],
    2,
    100_000,
    1,
  );
  invariant("evidence reservation keeps one source per covered issue", selected.map((s) => s.id), [EVIDENCE[0].id, EVIDENCE[1].id]);
  invariantTrue(
    "Arizona issue queries target the controlling federal hierarchy",
    providerQuery("courtlistener", { issueId: "one", question: "lease", query: "lease rejection" }, "D. Arizona / Ninth Circuit").includes("court_id:arb"),
  );
  invariant(
    "Ninth Circuit authority outranks an otherwise equal out-of-circuit case",
    forumAuthorityBoost({ ...EVIDENCE[0], jurisdiction: "us", court: "Court of Appeals for the Ninth Circuit" }, "D. Arizona / Ninth Circuit"),
    1.4,
  );
  const militaryLease = {
    ...EVIDENCE[0],
    title: "Military land acquisition regulation",
    citation: "32 C.F.R. Part 644",
    excerpt: "Rules for acquiring and leasing land for military purposes.",
  };
  invariantTrue(
    "a federal source mentioning lease is not coverage for Chapter 11 rejection",
    !sourceRespondsToIssue(militaryLease, "May a Chapter 11 debtor assume or reject an unexpired commercial lease?"),
  );
  invariantTrue(
    "the governing provision is responsive to the Chapter 11 lease issue",
    sourceRespondsToIssue(
      { ...EVIDENCE[0], citation: "11 U.S.C. § 365", title: "Executory contracts and unexpired leases", excerpt: "The trustee may assume or reject any executory contract or unexpired lease." },
      "May a Chapter 11 debtor assume or reject an unexpired commercial lease?",
    ),
  );
  const texasDefence = "How do Texas authorities address an open-and-obvious water condition, route choices, and comparative responsibility?";
  invariantTrue(
    "Texas open-and-obvious questions expand into premises-liability doctrine",
    expandQuery(texasDefence, ["us"]).concepts.includes("open-obvious-comparative-responsibility"),
  );
  const texasQuery = providerQuery(
    "courtlistener",
    { issueId: "tx-defence", question: texasDefence, query: texasDefence },
    "Texas state courts, Harris County",
    ["us-state"],
  );
  invariantTrue(
    "Texas state case search uses legal terms of art inside Texas appellate courts",
    texasQuery.includes('"open and obvious premises liability"') && texasQuery.includes("court_id:texapp"),
    texasQuery,
  );
  invariantTrue(
    "release coverage refuses five covered issues and one uncovered issue",
    !hasCompleteIssueCoverage([
      ...Array.from({ length: 5 }, (_, index) => ({
        issueId: `covered-${index}`,
        question: "material issue",
        queries: ["query"],
        sourceIds: ["source"],
        usableSourceIds: ["source"],
        status: "covered" as const,
      })),
      { issueId: "gap", question: "material gap", queries: ["query"], sourceIds: [], usableSourceIds: [], status: "uncovered" as const },
    ]),
  );
  invariantTrue(
    "CCTV preservation questions expand into spoliation doctrine",
    expandQuery(
      "What follows from loss or alteration of CCTV and inspection records?",
      ["us"],
    ).concepts.includes("evidence-preservation-spoliation"),
  );
  invariant(
    "the free-tier CourtListener envelope leaves room for search and verification",
    Number(process.env.COURTLISTENER_DEEPEN_PER_RUN || 3),
    3,
  );
  invariantTrue(
    "New York state matters skip federal-only statute and rule repositories",
    !providerAppliesToSystems("govinfo", ["us-state"]) &&
      !providerAppliesToSystems("ecfr", ["us-state"]) &&
      !providerAppliesToSystems("federalregister", ["us-state"]),
  );
  invariantTrue(
    "New York state matters retain state statutes and all US case law",
    providerAppliesToSystems("vaquill", ["us-state"]) &&
      providerAppliesToSystems("courtlistener", ["us-state"]),
  );
  invariantTrue(
    "S.D.N.Y. federal matters skip state-only statutes",
    !providerAppliesToSystems("vaquill", ["us-fed"]) &&
      providerAppliesToSystems("govinfo", ["us-fed"]),
  );
  invariantTrue(
    "New York customer-relationship issues expand beyond generic non-compete language",
    expandQuery(
      "Are the customer relationships, confidential information, and salesperson knowledge protectable?",
      ["us"],
    ).concepts.includes("confidential-information-customer-relationships"),
  );

  heading("Receipt — a survey's evidence answers only its own plan");
  group("receipt-scope");
  resetEvidenceCache();
  const Q = "When can a liquidator disclaim an onerous lease?";
  const payload = { sweeps: [], sources: EVIDENCE, retrieval: undefined as never };

  const ew = keepEvidence(Q, ["uk"], payload, { governingSystems: ["uk-ew"] });
  invariantTrue(
    "a receipt minted for England & Wales does NOT redeem against Scotland",
    takeEvidence(ew, Q, ["uk"], { governingSystems: ["uk-sc"] }) === null,
    "same words, same bucket, different law — and no citation check downstream would notice",
  );
  const forumReceipt = keepEvidence(Q, ["us"], payload, {
    schemaVersion: "alignment-v2",
    governingSystems: ["us-fed"],
    forum: "D. Arizona",
  });
  invariantTrue(
    "changing forum invalidates a survey receipt",
    takeEvidence(forumReceipt, Q, ["us"], {
      schemaVersion: "alignment-v2",
      governingSystems: ["us-fed"],
      forum: "Ninth Circuit",
    }) === null,
  );
  const ew2 = keepEvidence(Q, ["uk"], payload, { governingSystems: ["uk-ew"] });
  invariantTrue(
    "…and does redeem against its own",
    takeEvidence(ew2, Q, ["uk"], { governingSystems: ["uk-ew"] }) !== null,
    "a matching plan was refused",
  );
  const named = keepEvidence(Q, ["uk"], payload, { namedAuthorities: ["Insolvency Act 1986, s. 178"] });
  invariantTrue(
    "adding a named authority changes what the receipt is a receipt for",
    takeEvidence(named, Q, ["uk"], { namedAuthorities: [] }) === null,
    "a receipt survived the lawyer naming a different provision",
  );

  heading("Targeted lane — fetching the provision the lawyer named");
  group("targeted-live");

  try {
    const s365 = await fetchUsCodeSection("11", "365");
    observed("11 U.S.C. § 365 resolves by citation", s365?.citation, "11 U.S.C. § 365");
    observed("…and arrives with text a model can reason from", (s365?.excerpt.length ?? 0) > 5_000, true);
    note(`§ 365 excerpt: ${s365?.excerpt.length ?? 0} characters`);

  } catch (err) {
    observed("govinfo link service reachable", (err as Error).message, "ok");
  }

  // Separately, so a miss here cannot hide the checks above it.
  try {
    observed(
      "a section that does not exist is a clean miss, not an exception",
      await fetchUsCodeSection("11", "99999"),
      null,
    );
  } catch (err) {
    observed("an unresolvable citation must not throw", (err as Error).message, "(no throw)");
  }

  try {
    const s178 = await fetchUkProvision("Insolvency Act 1986", "178");
    observed("s. 178 resolves by citation", s178?.citation, "Insolvency Act 1986, s. 178");
    observed("…carrying its DECLARED extent, not a guess", s178?.extent, "E+W+S");
    observed(
      "…and it is the Act, not the 2020 regulations that amend it",
      s178?.url.includes("/ukpga/1986/45/"),
      true,
    );
  } catch (err) {
    observed("legislation.gov.uk reachable", (err as Error).message, "ok");
  }

  group("targeted-lane");
  const laneUs = await fetchNamedAuthorities([S365], ["us"]);
  observed("the lane reports what it resolved", laneUs.outcomes[0]?.resolved, true);
  const laneWrongScope = await fetchNamedAuthorities([S178], ["us"]);
  invariant(
    "a UK authority is not fetched on a US-only search",
    laneWrongScope.sources.length,
    0,
  );

  heading("The Arizona matter — the failure that started this");
  group("arizona");
  const arizona = await gatherEvidence(
    "Our client leases a retail unit in Phoenix. The tenant just filed Chapter 11 and has gone quiet on rent. Where do we stand?",
    ["us"],
    undefined,
    ["May the debtor assume or reject the unexpired lease, and on what timetable?"],
    { governingSystems: ["us-fed"], namedAuthorities: [], forum: "D. Arizona / Ninth Circuit" },
  );

  const rank = arizona.sources.findIndex((s) => (s.citation ?? "").includes("11 U.S.C. § 365"));
  observed("§ 365 is discovered from the client-style issue without being named", rank >= 0, true);
  observed("…and it is in the first two authorities the model reads", rank >= 0 && rank < 2, true);
  note(`${arizona.sources.length} sources · § 365 at rank ${rank + 1} · ${arizona.retrieval.offSystem ?? 0} dropped off-system`);
  note(`provider calls ${arizona.retrieval.providerCalls?.issued} of ${arizona.retrieval.providerCalls?.budget}`);

  observed(
    "the run stayed inside its provider-call budget",
    (arizona.retrieval.providerCalls?.issued ?? 0) <= PROVIDER_SEARCH_BUDGET,
    true,
  );
  observed(
    "no state-court decision reaches a federal matter",
    arizona.sources.some((s) => (s.court ?? "").includes("Court of Appeals of Oregon")),
    false,
  );
}
