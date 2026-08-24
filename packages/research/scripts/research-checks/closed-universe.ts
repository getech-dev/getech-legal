// The closed universe: the promise that the model can only rely on law this
// engine actually retrieved.
//
// Every check here corresponds to a defect found on 30 July 2026 and reproduced
// live before it was fixed. They are written as invariants — no network — because
// the decision to keep or drop a finding must not depend on whether a government
// API answered. Under the corrected design it does not: the evidence set decides,
// and a resolver only characterises a failure after the fact.

import { verifyFindings, verifyMemo } from "../../src/verify";
import type { Memo } from "../../src/types";
import { EVIDENCE, euRegulation, finding, ukStatute, usCase, usStatute } from "./fixtures";
import { group, heading, invariant, note } from "./harness";

const kept = async (text: string, ids?: string[]) =>
  (await verifyFindings([finding(text, ids)], EVIDENCE)).findings.length;

const reasonFor = async (text: string, ids?: string[]) =>
  (await verifyFindings([finding(text, ids)], EVIDENCE)).verification.dropped[0]?.reason ?? "";

export async function run(): Promise<void> {
  heading("Closed universe — fabricated authority must never survive");
  group("closed-universe");

  // THE ONE THAT MATTERED MOST. normaliseCite used to cut a citation at its
  // first bracket, so every EU instrument reduced to the bare word "regulation"
  // and compared equal to every other. An invented regulation number passed
  // whenever any real EU regulation was in evidence.
  invariant(
    "a fabricated EU regulation is dropped even though a real one is in evidence",
    await kept("Under Regulation (EU) 9999/999 the debtor must notify the court."),
    0,
  );
  invariant(
    "a fabricated EU directive is dropped",
    await kept("Directive (EU) 9999/12 requires consultation of employees."),
    0,
  );
  invariant(
    "the real regulation in evidence is still usable",
    await kept("Regulation (EU) 2016/679 governs the processing of personal data.", [
      euRegulation.id,
    ]),
    1,
  );

  // Being real is not a way in. A citation the search never returned is one the
  // model produced from memory, which is the single thing this product exists to
  // prevent — regardless of whether the authority happens to exist.
  invariant(
    "a REAL but unretrieved EU regulation is dropped",
    await kept("Regulation (EU) 2015/848 governs cross-border insolvency proceedings."),
    0,
  );
  invariant(
    "a REAL but unretrieved UK judgment is dropped",
    await kept("The point was settled in [2015] UKSC 72."),
    0,
  );
  invariant(
    "a REAL but unretrieved US reporter citation is dropped",
    await kept("See 549 U.S. 443 on the standard applied."),
    0,
  );
  invariant(
    "a REAL but unretrieved CJEU ECLI is dropped",
    await kept("ECLI:EU:C:2015:650 addressed the same question."),
    0,
  );

  // A different section of an Act we did retrieve is still an authority we did
  // not retrieve. Narrowing below the retrieved section is fine; moving to a
  // different one is not.
  invariant(
    "a different section of a retrieved Act is dropped",
    await kept("The Insolvency Act 1986, s. 300 provides otherwise.", [ukStatute.id]),
    0,
  );
  invariant(
    "…and so is the same claim written 'section 300' rather than 's. 300'",
    await kept("The Insolvency Act 1986, section 300 provides otherwise.", [ukStatute.id]),
    0,
  );
  invariant(
    "but the RETRIEVED section survives however it is spelled",
    await kept("Insolvency Act 1986, section 178 permits disclaimer.", [ukStatute.id]),
    1,
  );

  heading("Closed universe — correct findings must never be deleted");
  group("false-positives");

  // Legal prose opens sentences with the article. UK_ACT_RE captured it, so the
  // needle never matched evidence titled without it, and a correct finding died.
  invariant(
    "sentence-initial 'The <Act> <year>' survives when that Act is in evidence",
    await kept("The Insolvency Act 1986 permits disclaimer of onerous property.", [ukStatute.id]),
    1,
  );
  invariant(
    "mid-sentence 'under the <Act> <year>' survives",
    await kept("A liquidator may, under the Insolvency Act 1986, disclaim onerous property.", [
      ukStatute.id,
    ]),
    1,
  );

  // Two spellings of one provision.
  invariant(
    "'11 USC § 365' survives against evidence spelled '11 U.S.C. § 365'",
    await kept("11 USC § 365 lets the trustee assume or reject an unexpired lease."),
    1,
  );
  invariant(
    "a subsection pinpoint below the retrieved section survives",
    await kept("Under 11 U.S.C. § 365(d)(4) the lease is deemed rejected if not assumed in time."),
    1,
  );
  invariant(
    "the retrieved US case survives cited by its reporter citation",
    await kept("In re Crown Books Corp., 269 B.R. 12, applied that provision.", ["cl-crown-books"]),
    1,
  );

  heading("Closed universe — citation identity is not over-collapsed");
  group("collision-safety");

  // The fix for the EU collision must not create a UK one: (Ch) and (Comm) are
  // different courts, so a trailing bracket is only a pinpoint after a section
  // reference.
  invariant(
    "a UK neutral citation keeps its division, so an unretrieved one is dropped",
    await kept("Applied in [2011] EWHC 3422 (Ch)."),
    0,
  );

  heading("Closed universe — the reason given is honest");
  group("drop-reasons");
  note("These read the reason text; the keep/drop decision above is what is load-bearing.");

  const remembered = await reasonFor(
    "Regulation (EU) 2015/848 governs cross-border insolvency proceedings.",
  );
  invariant(
    "a real-but-unretrieved authority is reported as remembered, not as fabricated",
    /never retrieved|not among the retrieved/i.test(remembered) &&
      !/fabricated/i.test(remembered),
    true,
  );
  note(`reason: ${remembered.slice(0, 150)}`);

  heading("Memo prose carries no citation strings");
  group("memo-prose");

  const memo: Memo = {
    title: "Disclaimer of onerous property",
    paragraphs: [
      [
        {
          text: "The Insolvency Act 1986 permits a liquidator to disclaim onerous property.",
          sourceIds: [ukStatute.id],
        },
        {
          text: "A liquidator may disclaim property that is unprofitable, notwithstanding earlier dealings with it.",
          sourceIds: [ukStatute.id],
        },
      ],
    ],
  };
  const checked = verifyMemo(memo, EVIDENCE);
  invariant(
    "a memo passage that writes its own citation is dropped",
    checked.dropped.length,
    1,
  );
  invariant(
    "the clean passage survives",
    checked.memo?.paragraphs[0]?.length ?? 0,
    1,
  );
  invariant(
    "a memo passage citing an unknown source id is dropped",
    verifyMemo(
      { title: "t", paragraphs: [[{ text: "A proposition.", sourceIds: ["no-such-id"] }]] },
      EVIDENCE,
    ).dropped.length,
    1,
  );
  invariant(
    "a memo passage with no citation at all is dropped",
    verifyMemo({ title: "t", paragraphs: [[{ text: "A proposition.", sourceIds: [] }]] }, EVIDENCE)
      .dropped.length,
    1,
  );
  invariant(
    "an unsupported case-treatment claim is dropped",
    verifyMemo(
      { title: "t", paragraphs: [[{ text: "The later court overruled the earlier authority.", sourceIds: [usCase.id] }]] },
      EVIDENCE,
    ).dropped.length,
    1,
  );
  invariant(
    "an express case-treatment claim survives",
    verifyMemo(
      { title: "t", paragraphs: [[{ text: "The later court overruled the earlier authority.", sourceIds: [usCase.id] }]] },
      EVIDENCE.map((source) => source.id === usCase.id ? { ...source, excerpt: "We expressly overrule the earlier decision because its rule is incompatible with the statute." } : source),
    ).memo?.paragraphs[0]?.length ?? 0,
    1,
  );
  invariant(
    "a limitation-of-liability subject description is not mistaken for precedent treatment",
    verifyMemo(
      {
        title: "t",
        paragraphs: [[{
          text: "The decision concerns a maritime limitation-of-liability proceeding, not employment leave.",
          sourceIds: [usCase.id],
        }]],
      },
      EVIDENCE.map((source) => source.id === usCase.id
        ? { ...source, excerpt: "The vessel owner brought a limitation-of-liability proceeding concerning a deckhand's maritime injury." }
        : source),
    ).memo?.paragraphs[0]?.length ?? 0,
    1,
  );
  for (const text of [
    "The following decisions establish the governing rule.",
    "It follows that the court must apply the statutory test.",
    "Relief is available in a limited number of cases.",
    "The court follows a de novo standard of review.",
    "The decision follows from the statute's plain text.",
    "The decision limits damages to actual loss.",
    "The case was limited to breach-of-contract claims.",
    "The statement of facts is followed by the court's analysis.",
    "Oral argument was followed by the court's questioning.",
    "The opinion distinguishes ordinary negligence from gross negligence.",
    "The distinguishing feature of the decision is the venue analysis.",
    "The court must distinguish the two standards.",
    "The court overruled the objection.",
    "The burden is reversed by the decision.",
    "The reverse mortgage issue is before the court.",
    "The court followed the opinion of counsel.",
    "The court followed the decision-making framework in the guidelines.",
    "The statute superseded the earlier common-law rule.",
  ]) {
    invariant(
      `ordinary legal prose is not mistaken for precedent treatment: ${text}`,
      verifyMemo(
        { title: "t", paragraphs: [[{ text, sourceIds: [usCase.id] }]] },
        EVIDENCE,
      ).memo?.paragraphs[0]?.length ?? 0,
      1,
    );
  }
  invariant(
    "a passive limitation-of-precedent claim is still detected",
    verifyMemo(
      { title: "t", paragraphs: [[{ text: "The earlier decision was limited by the later court.", sourceIds: [usCase.id] }]] },
      EVIDENCE,
    ).dropped.length,
    1,
  );
  for (const text of [
    "This precedent has been narrowly limited in later cases.",
    "The authority was subsequently followed by later courts.",
    "Courts have consistently followed this precedent.",
    "The court followed Smith.",
    "The panel distinguished Brown.",
    "The court overruled Smith in its 2019 term without citing authority.",
    "The panel distinguished Brown v. Board because the facts differed.",
  ]) {
    invariant(
      `realistic ambiguous-verb treatment remains detected: ${text}`,
      verifyMemo(
        { title: "t", paragraphs: [[{ text, sourceIds: [usCase.id] }]] },
        EVIDENCE,
      ).dropped.length,
      1,
    );
  }
  invariant(
    "a negated treatment verb cannot support the opposite claim",
    verifyMemo(
      { title: "t", paragraphs: [[{ text: "The later court overruled the earlier authority.", sourceIds: [usCase.id] }]] },
      EVIDENCE.map((source) => source.id === usCase.id ? { ...source, excerpt: "We decline to overrule the earlier decision and instead reaffirm it." } : source),
    ).dropped.length,
    1,
  );
  invariant(
    "a padded refusal to overrule cannot support an overruling claim",
    verifyMemo(
      { title: "t", paragraphs: [[{ text: "The court overruled Smith.", sourceIds: [usCase.id] }]] },
      EVIDENCE.map((source) => source.id === usCase.id
        ? { ...source, excerpt: "We decline, for the reasons that follow and consistent with settled principles of stare decisis, to overrule Smith." }
        : source),
    ).dropped.length,
    1,
  );
  invariant(
    "an unrelated earlier treatment word cannot hijack the claimed treatment verb",
    verifyMemo(
      { title: "t", paragraphs: [[{ text: "Although we declined to overrule it, the panel distinguished the controlling authority.", sourceIds: [usCase.id] }]] },
      EVIDENCE.map((source) => source.id === usCase.id
        ? { ...source, excerpt: "We overrule Smith because its rule is incompatible with the statute." }
        : source),
    ).dropped.length,
    1,
  );
  invariant(
    "actorless passive source treatment can support the corresponding claim",
    verifyMemo(
      { title: "t", paragraphs: [[{ text: "The court overruled Smith.", sourceIds: [usCase.id] }]] },
      EVIDENCE.map((source) => source.id === usCase.id ? { ...source, excerpt: "Smith is overruled." } : source),
    ).memo?.paragraphs[0]?.length ?? 0,
    1,
  );
  invariant(
    "pronoun-only source treatment cannot guess the concrete treated authority",
    verifyMemo(
      { title: "t", paragraphs: [[{ text: "The court overruled Smith.", sourceIds: [usCase.id] }]] },
      EVIDENCE.map((source) => source.id === usCase.id ? { ...source, excerpt: "Smith supplied the governing rule. We now overrule it." } : source),
    ).dropped.length,
    1,
  );
  invariant(
    "treatment of a different named case cannot support the claimed case treatment",
    verifyMemo(
      { title: "t", paragraphs: [[{ text: "The court overruled Smith.", sourceIds: [usCase.id] }]] },
      EVIDENCE.map((source) => source.id === usCase.id ? { ...source, excerpt: "We overrule Doe." } : source),
    ).dropped.length,
    1,
  );
  invariant(
    "not hesitate to overrule is affirmative rather than a negated treatment",
    verifyMemo(
      { title: "t", paragraphs: [[{ text: "The court overruled Smith.", sourceIds: [usCase.id] }]] },
      EVIDENCE.map((source) => source.id === usCase.id ? { ...source, excerpt: "Smith is unsound. We did not hesitate to overrule Smith." } : source),
    ).memo?.paragraphs[0]?.length ?? 0,
    1,
  );
  for (const { claim, excerpt } of [
    { claim: "The court overruled Smith.", excerpt: "Smith hasn't been overruled." },
    { claim: "The court overruled Smith.", excerpt: "The court didn't overrule Smith." },
    { claim: "The court followed Smith.", excerpt: "We no longer follow Smith." },
  ]) {
    invariant(
      `contracted or no-longer negation cannot support treatment: ${excerpt}`,
      verifyMemo(
        { title: "t", paragraphs: [[{ text: claim, sourceIds: [usCase.id] }]] },
        EVIDENCE.map((source) => source.id === usCase.id ? { ...source, excerpt } : source),
      ).dropped.length,
      1,
    );
  }

  heading("The gate never fails open when the extractor is unavailable");
  group("fail-safe");

  // The model-assisted extractor widens recall; it must never be load-bearing.
  // Every invariant above ran in this process, and this environment has no model
  // credential, so they all held on the pattern floor alone — which is the
  // property being asserted. Stated explicitly so a future change that makes the
  // extractor mandatory fails here rather than in production.
  const scan = (await verifyFindings([finding("A plain proposition.")], EVIDENCE)).verification
    .citationScan;
  note(`citation scan in this environment: ${scan}`);
  invariant(
    "the scan reports honestly which passes ran",
    scan === "patterns+model" || scan === "patterns-only",
    true,
  );
  invariant(
    "a fabricated EU regulation is still caught with no extractor available",
    await kept("Under Regulation (EU) 9999/999 the debtor must notify the court."),
    0,
  );
  invariant(
    "a real-but-unretrieved authority is still caught with no extractor available",
    await kept("Regulation (EU) 2015/848 governs cross-border insolvency proceedings."),
    0,
  );

  // Rules 1 and 2, restated as checks so a refactor cannot quietly remove them.
  heading("Findings without citations, or citing outside the universe");
  group("core-rules");
  invariant(
    "a finding with no source ids is dropped",
    (await verifyFindings([{ text: "An unsupported assertion.", sourceIds: [], adverse: false }], EVIDENCE))
      .findings.length,
    0,
  );
  invariant(
    "a finding citing an unknown source id is dropped",
    (await verifyFindings(
      [{ text: "An assertion.", sourceIds: ["invented-id"], adverse: false }],
      EVIDENCE,
    )).findings.length,
    0,
  );
  invariant(
    "a clean finding on a retrieved source is kept",
    await kept("A trustee may reject an unexpired lease of nonresidential real property.", [
      usStatute.id,
    ]),
    1,
  );
}
