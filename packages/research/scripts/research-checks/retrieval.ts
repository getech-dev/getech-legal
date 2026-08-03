// Retrieval recall: does a question actually find the law that answers it?
//
// This is the check a legal research tool most needs and is easiest to skip,
// because it is the only one that asks whether the thing works rather than
// whether it is internally consistent. Every case below has a known right answer
// — the provision a lawyer would name — and asserts that the provision is in the
// result set.
//
// These are regression guards over hard-won behaviour, not aspirations. Each
// answer was reached by real work: 11 U.S.C. § 365 was ABSENT from US results
// until the vocabulary bridge and BM25 ranking landed, and it is the provision
// that governs the question, so its absence would mean the engine had quietly
// regressed to keyword noise while still looking busy.
//
// `observed`, because they need the live repositories. Read the failures: a miss
// here is either a genuine regression or an upstream API that changed shape, and
// both are things worth knowing before a client finds them.

import { gatherEvidence } from "../../src/engine";
import { isSubstantive } from "../../src/evidence";
import type { Jurisdiction, LegalSource } from "../../src/types";
import { group, heading, invariant, note, observed } from "./harness";

type Case = {
  what: string;
  question: string;
  where: Jurisdiction[];
  /** A regex the citation or title of at least one retrieved source must match. */
  mustFind: RegExp;
  /** What a lawyer would call the right answer, for the failure message. */
  answer: string;
};

const CASES: Case[] = [
  {
    what: "US — the provision governing rejection of an unexpired lease",
    question: "When can a trustee in bankruptcy disclaim or reject a commercial lease?",
    where: ["us"],
    mustFind: /11\s+U\.?\s?S\.?\s?C\.?\s*§*\s*365|unexpired lease/i,
    answer: "11 U.S.C. § 365 (executory contracts and unexpired leases)",
  },
  {
    what: "UK — the disclaimer of onerous property provisions",
    question: "When can a liquidator disclaim an onerous lease?",
    where: ["uk"],
    mustFind: /Insolvency Act 1986|disclaim/i,
    answer: "Insolvency Act 1986 (disclaimer of onerous property)",
  },
  {
    // Passes today: EUR-Lex returns Schrems II, which is the leading CJEU
    // authority on transfers out.
    what: "EU — the case law on transfers of personal data",
    question: "What safeguards are required to transfer personal data outside the UK?",
    where: ["eu"],
    mustFind: /C:2020:559|Schrems|Facebook Ireland/i,
    answer: "Data Protection Commissioner v Facebook Ireland (Schrems II)",
  },
  {
    // Formerly the observed regression called "item 10". It is now a permanent
    // recall guard: issue-scoped retrieval must find both the case law and the
    // instrument supplying the rule.
    what: "EU — the INSTRUMENT governing transfers",
    question: "What safeguards are required to transfer personal data outside the UK?",
    where: ["eu"],
    mustFind: /2016\/679|general data protection/i,
    answer: "Regulation (EU) 2016/679 (GDPR), Chapter V",
  },
];

function describes(source: LegalSource, pattern: RegExp): boolean {
  return pattern.test(source.citation ?? "") || pattern.test(source.title);
}

export async function run(): Promise<void> {
  heading("Retrieval recall — does the question find the law?");
  group("retrieval-recall");

  for (const c of CASES) {
    const run = await gatherEvidence(c.question, c.where);
    const hit = run.sources.find((s) => describes(s, c.mustFind));
    observed(c.what, Boolean(hit), true);
    if (hit) {
      note(`found: ${hit.citation ?? hit.title} (${hit.provider}, rank ${run.sources.indexOf(hit) + 1} of ${run.sources.length})`);
    } else {
      note(`MISSED — expected something matching ${c.answer}`);
      note(`retrieved instead: ${run.sources.slice(0, 4).map((s) => s.citation ?? s.title).join(" · ") || "nothing"}`);
    }

    // A result set that is mostly text-free is a result set a brief cannot be
    // written from. This is the metric the honest-counting work exists to expose,
    // so it is worth watching rather than trusting.
    const usable = run.sources.filter(isSubstantive).length;
    observed(
      `${c.what} — a majority of results carry usable text`,
      run.sources.length > 0 && usable * 2 >= run.sources.length,
      true,
    );
    note(`${usable} of ${run.sources.length} carry usable text`);
  }

  const alignedUkQuestion =
    "A liquidator wants to determine whether an onerous commercial lease can be disclaimed in England and Wales, what procedure applies, and what claims remain for the landlord.";
  const alignedUk = await gatherEvidence(
    alignedUkQuestion,
    ["uk"],
    undefined,
    [
      "What authority and procedure govern the proposed disclaimer?",
      "What claim may the landlord assert following disclaimer?",
    ],
  );
  observed(
    "UK — a verbose confirmed plan still retrieves the governing disclaimer provision",
    alignedUk.sources.some((source) =>
      /Insolvency Act 1986,?\s+s\.?\s*178/i.test(
        `${source.citation ?? ""} ${source.title}`,
      ),
    ),
    true,
  );

  heading("Retrieval — jurisdictions do not leak into each other");
  group("jurisdiction-separation");

  // A question scoped to one legal system must not return another's law. Blending
  // systems is the failure mode a multi-jurisdiction engine has that a
  // single-jurisdiction one does not, and it is invisible in a finished document.
  const ukOnly = await gatherEvidence("When can a liquidator disclaim an onerous lease?", ["uk"]);
  observed(
    "a UK-scoped search returns only UK sources",
    ukOnly.sources.every((s) => s.jurisdiction === "uk"),
    true,
  );
  const strays = ukOnly.sources.filter((s) => s.jurisdiction !== "uk");
  if (strays.length > 0) {
    note(`strays: ${strays.map((s) => `${s.jurisdiction}:${s.citation ?? s.title}`).join(" · ")}`);
  }
  observed(
    "…and every non-UK sweep is reported as skipped",
    ukOnly.sweeps
      .filter((s) => s.jurisdiction !== "uk")
      .every((s) => s.status === "skipped" || s.status === "not_licensed"),
    true,
  );

  // Scope narrowing has to be a real lever, not decoration — it is the control a
  // user reaches for when a search is slow.
  const everywhere = await gatherEvidence("When can a liquidator disclaim an onerous lease?", [
    "us",
    "uk",
    "eu",
  ]);
  observed(
    "a wider scope retrieves at least as much as a narrow one",
    everywhere.sources.length >= ukOnly.sources.length,
    true,
  );
  note(`uk-only ${ukOnly.sources.length} sources · us+uk+eu ${everywhere.sources.length} sources`);

  // Pure logic, so an invariant: the retrieval report must describe the run
  // rather than assert a number nobody can check.
  invariant(
    "the retrieval report counts what it actually returned",
    everywhere.retrieval.retrieved,
    everywhere.sources.length,
  );
}
