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
  hasAnyIssueReadyForSynthesis,
  classifyIssueCoverage,
  condenseLongSource,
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
import { extractCfrXmlText } from "../../src/providers/ecfr";
import { fetchUkProvision } from "../../src/providers/legislation";
import { allowedStatusesForStateCitation, stateCitationNormCandidates } from "../../src/providers/open-us-law";
import { keepEvidence, takeEvidence, resetEvidenceCache } from "../../src/evidence-cache";
import { validateAlignmentPlan } from "../../src/alignment/validate";
import type { NamedAuthority } from "../../src/alignment/types";
import { expandQuery, searchQueries } from "../../src/expand";
import { canonicalStateCitation, stateCodesOf } from "../../src/providers/open-us-law";
import { isSubstantive } from "../../src/evidence";
import { applyPropositionVerification, assessPropositionCoverage } from "../../src/proposition-coverage";
import { appendCoverageDisclosures, appendMissingVerifiedFindings } from "../../src/coverage-disclosure";
import { explicitlyCommissionsResearch } from "../../src/conversation";
import { groundPropositionChecks } from "../../src/proposition-verifier";
import { caseNameMatches, courtFromCitationParenthetical, courtListenerCaseNameQuery, courtListenerErrorDetail, docketCitationFromText, docketNumberMatches, extractOpinionText, observeCourtListenerRateLimit, preferredOpinionText, reporterCitationFromText, reporterCitationMatches } from "../../src/providers/courtlistener";
import { compileAuthorityQuery, executeAuthorityIndexTransaction } from "../../src/index/db";
import { courtListenerRateLimitMetadataWrite, deriveCourtListenerRateLimitMetadata, mergePersistedCourtListenerCooldown } from "../../src/providers/rate-limit-metadata";
import { authorityStoragePolicy } from "../../src/index/policy";
import { EVIDENCE } from "./fixtures";
import { group, heading, invariant, invariantTrue, note, observed } from "./harness";
import { readFileSync } from "node:fs";
import { Document, Packer, Paragraph } from "docx";
import { assertSafeDocxArchive, AttachmentInputError } from "../../../../apps/web/lib/research/attachment-validation";

// The APA lane's full reviewed anchor set. Asserted as one list so that adding
// an anchor is a deliberate edit here rather than a silent widening: the lane
// must keep the review statute and Loper Bright first, and every later entry
// must be a source-reviewed anchor, not a keyword-matched extra.
const APA_LANE_AUTHORITIES = [
  "5 U.S.C. § 706",
  "Loper Bright Enterprises v. Raimondo, 603 U.S. 369 (2024)",
  "Motor Vehicle Manufacturers Association v. State Farm Mutual Automobile Insurance Co., 463 U.S. 29 (1983)",
  "Corner Post, Inc. v. Board of Governors of the Federal Reserve System, 603 U.S. 799 (2024)",
  "Allied-Signal, Inc. v. United States Nuclear Regulatory Commission, 988 F.2d 146 (D.C. Cir. 1993)",
];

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
  invariant("asking what research would help stays conversational", explicitlyCommissionsResearch("What focused legal research would be most useful here?"), false);
  invariant("a request to hold off stays conversational", explicitlyCommissionsResearch("Don't research yet; help me think."), false);
  invariant("an explicit research commission advances", explicitlyCommissionsResearch("Please research New York spoliation standards and prepare a memo."), true);
  heading("Partial coverage remains visible in the lawyer-facing memo");
  group("coverage-disclosure");
  const disclosed = appendCoverageDisclosures(
    { title: "Fixture", paragraphs: [[{ text: "Supported rule.", sourceIds: ["src-1"] }]] },
    [
      { issueId: "i1", question: "What rule applies?", queries: ["rule"], sourceIds: ["src-1"], usableSourceIds: ["src-1"], status: "covered" },
      { issueId: "i2", question: "What exception applies?", queries: ["exception"], sourceIds: [], usableSourceIds: [], status: "provider-failed" },
    ],
    [{ provider: "courtlistener", label: "US case law — CourtListener", jurisdiction: "us", status: "error", found: 0, ms: 1 }],
    new Set(["i1"]),
  );
  const disclosureText = disclosed?.paragraphs.flat().map((p) => p.text).join(" ") ?? "";
  invariantTrue("a supported paragraph is preserved", /Supported rule/.test(disclosureText));
  const emptyMemoDisclosure = appendCoverageDisclosures(
    undefined,
    [{ issueId: "i3", question: "Which authority is available?", queries: ["authority"], sourceIds: [], usableSourceIds: [], status: "provider-failed" }],
    [{ provider: "courtlistener", label: "US case law â€” CourtListener", jurisdiction: "us", status: "error", found: 0, ms: 1 }],
  );
  invariantTrue(
    "an evidence-empty run still renders its research-status disclosure",
    /Which authority is available/.test(emptyMemoDisclosure?.paragraphs.flat().map((p) => p.text).join(" ") ?? ""),
  );
  invariantTrue("an uncovered material issue is named", /What exception applies/.test(disclosureText));
  invariantTrue("the run refuses to infer absence from provider failure", /do not infer that missing authority does not exist/i.test(disclosureText));
  invariant(
    "covered issues are not falsely listed as unresolved",
    /What rule applies/.test(disclosureText),
    false,
  );
  const missingVerified = appendCoverageDisclosures(
    { title: "Fixture", paragraphs: [[{ text: "Analysis for a different issue.", sourceIds: ["src-1"], issueId: "i1" }]] },
    [{ issueId: "i2", question: "Was the covered issue actually answered?", queries: ["q"], sourceIds: ["src-2"], usableSourceIds: ["src-2"], status: "covered" }],
    [],
    new Set(["i1"]),
  );
  invariantTrue(
    "a covered issue with no surviving verified proposition is disclosed rather than suppressed",
    /no independently verified proposition survived/i.test(missingVerified?.paragraphs.flat().map((p) => p.text).join(" ") ?? ""),
  );
  const completedMemo = appendMissingVerifiedFindings(
    { title: "Fixture", paragraphs: [[{ text: "The landlord must provide a written statement.", sourceIds: ["s1"], issueId: "i1", propositionKind: "governing-rule" }]] },
    [
      { text: "The landlord must provide the contract-holder with a written statement.", sourceIds: ["s1"], issueId: "i1", propositionKind: "governing-rule", adverse: false },
      { text: "Daily compensation equals the daily rent for a written-statement failure.", sourceIds: ["s2"], issueId: "i1", propositionKind: "remedy", adverse: false },
    ],
  );
  const completedText = completedMemo?.paragraphs.flat().map((p) => p.text).join(" ") ?? "";
  invariant(
    "a materially represented verified rule is not duplicated",
    (completedText.match(/landlord must provide/gi) ?? []).length,
    1,
  );
  invariantTrue(
    "a distinct verified remedy removed from the draft memo is backfilled",
    /Daily compensation equals the daily rent/.test(completedText),
  );
  const semanticBackfill = appendMissingVerifiedFindings(
    { title: "Fixture", paragraphs: [[{ text: "A company that omits preservation policies for professional messages in personal accounts may be responsible for foreseeable deletion.", sourceIds: ["s1"], issueId: "i1" }]] },
    [{ text: "Foreseeable deletion of professional communications from personal accounts may be treated as the company's error when it lacked preservation policies or tools.", sourceIds: ["s1"], issueId: "i1", propositionKind: "adverse-authority", adverse: true }],
  );
  invariant("a semantically represented verified finding is not appended as repetitive prose", semanticBackfill?.paragraphs.length ?? 0, 1);
  const emptyMemoBackfill = appendMissingVerifiedFindings(
    { title: "Verified findings", paragraphs: [] },
    [{ text: "The statutory cancellation bar applies only after an aggravated-felony classification.", sourceIds: ["s4"], issueId: "i4", propositionKind: "governing-rule", adverse: false }],
  );
  invariantTrue(
    "a verified finding survives when every model memo paragraph is rejected",
    /statutory cancellation bar applies/.test(emptyMemoBackfill?.paragraphs.flat().map((p) => p.text).join(" ") ?? ""),
  );
  const absentMemoBackfill = appendMissingVerifiedFindings(
    undefined,
    [{ text: "Deletion after preservation duties attach may support sanctions.", sourceIds: ["s5"], issueId: "i5", propositionKind: "remedy", adverse: false }],
  );
  invariantTrue(
    "verified findings produce a restrained memo when the synthesis shell is absent",
    absentMemoBackfill?.title === "Verified research findings" &&
      /may support sanctions/.test(absentMemoBackfill.paragraphs.flat().map((p) => p.text).join(" ")),
  );
  const governingRuleBackfill = appendMissingVerifiedFindings(
    { title: "Fixture", paragraphs: [[{ text: "A manifestly closer connection may displace the default.", sourceIds: ["s2"], issueId: "i2", propositionKind: "exception-defense" }]] },
    [
      { text: "A services contract defaults to the service provider's habitual residence.", sourceIds: ["s1"], issueId: "i2", propositionKind: "governing-rule", adverse: false },
      { text: "Habitual residence is fixed at contract conclusion.", sourceIds: ["s3"], issueId: "i2", propositionKind: "governing-rule", adverse: false },
    ],
  );
  const governingRuleText = governingRuleBackfill?.paragraphs.flat().map((p) => p.text).join(" ") ?? "";
  invariantTrue(
    "a verified governing rule omitted from an exception-only memo is backfilled",
    /services contract defaults/.test(governingRuleText),
  );
  invariant(
    "governing-rule backfill is bounded to one proposition per issue",
    /Habitual residence is fixed/.test(governingRuleText),
    false,
  );
  const defenceBackfill = appendMissingVerifiedFindings(
    { title: "Fixture", paragraphs: [[{ text: "The director met the knowledge threshold.", sourceIds: ["s1"], issueId: "i3", propositionKind: "governing-rule" }]] },
    [
      { text: "The director avoids liability by taking every required loss-minimising step.", sourceIds: ["s2"], issueId: "i3", propositionKind: "exception-defense", adverse: false },
      { text: "A second formulation of the same defence.", sourceIds: ["s3"], issueId: "i3", propositionKind: "exception-defense", adverse: false },
    ],
  );
  const defenceText = defenceBackfill?.paragraphs.flat().map((p) => p.text).join(" ") ?? "";
  invariantTrue("a verified defence omitted from the memo is backfilled", /every required loss-minimising step/.test(defenceText));
  invariant("defence backfill is bounded to one proposition per issue", /second formulation/.test(defenceText), false);

  heading("CourtListener opinion-text contract");
  group("provider text fields");
  const genuineDocx = Buffer.from(await Packer.toBuffer(new Document({
    sections: [{ children: [new Paragraph("Synthetic attachment validation fixture.")] }],
  })));
  let genuineDocxAccepted = true;
  try { assertSafeDocxArchive(genuineDocx); } catch { genuineDocxAccepted = false; }
  invariantTrue("a genuine generated DOCX passes the pre-decompression safety gate", genuineDocxAccepted);
  const forgedExpansionDocx = Buffer.from(genuineDocx);
  let centralOffset = forgedExpansionDocx.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
  let forged = false;
  while (centralOffset >= 0 && centralOffset + 46 <= forgedExpansionDocx.length) {
    const nameLength = forgedExpansionDocx.readUInt16LE(centralOffset + 28);
    const extraLength = forgedExpansionDocx.readUInt16LE(centralOffset + 30);
    const commentLength = forgedExpansionDocx.readUInt16LE(centralOffset + 32);
    const name = forgedExpansionDocx.subarray(centralOffset + 46, centralOffset + 46 + nameLength).toString("utf8");
    if (name === "word/document.xml") {
      forgedExpansionDocx.writeUInt32LE(21 * 1024 * 1024, centralOffset + 24);
      forged = true;
      break;
    }
    centralOffset += 46 + nameLength + extraLength + commentLength;
  }
  invariantTrue("the DOCX bomb fixture modifies the document entry rather than a decoy", forged);
  let expansionRejected = false;
  try {
    assertSafeDocxArchive(forgedExpansionDocx);
  } catch (error) {
    expansionRejected = error instanceof AttachmentInputError && error.status === 413;
  }
  invariantTrue("a DOCX claiming an oversized expanded document is rejected before parsing", expansionRejected);
  const extracted = extractOpinionText({
    plain_text: "short record",
    html_with_citations: "<p>A materially longer opinion representation with the court's reasoning.</p>",
    xml_harvard: "<opinion><p>medium representation</p></opinion>",
  });
  invariant(
    "the longest populated opinion representation wins",
    extracted,
    "A materially longer opinion representation with the court's reasoning.",
  );
  invariant(
    "empty opinion fields remain text-unavailable",
    extractOpinionText({ plain_text: "", html: "" }),
    "",
  );
  invariantTrue(
    "a CourtListener fragment is never substantive evidence",
    !isSubstantive({
      id: "cl-fragment",
      provider: "courtlistener",
      jurisdiction: "us",
      type: "case",
      title: "Fragment",
      url: "https://www.courtlistener.com/",
      excerpt: "x".repeat(169),
      textCompleteness: "passage",
    }),
  );
  invariant("exact supplied-case matching accepts the intended caption", caseNameMatches("Riley v. California", "Riley v. California"), true);
  invariant("exact supplied-case matching rejects a topical homonym", caseNameMatches("Riley v. California", "Riley v. California Erectors, Inc."), false);
  // Reporters abbreviate as house style. Measured on the certification host:
  // the abbreviated caption made a reviewed anchor unresolvable, and the miss
  // was reported in words that read like a finding about the law.
  invariant("a reporter abbreviation still matches the same case",
    caseNameMatches("Ververka v. Department of Veterans Affairs", "Ververka v. Dept. of Veterans Affairs"), true);
  invariant("corporate form does not decide identity",
    caseNameMatches("Acme Co. v. Byrne", "Acme Company v. Byrne"), true);
  invariant("the California People abbreviation resolves",
    caseNameMatches("People ex rel. Garcia-Brower v. Kolla's, Inc.", "P. ex rel. Garcia-Brower v. Kolla's"), true);
  // Canonicalisation must not pull two DIFFERENT names together.
  invariant("abbreviation mapping does not merge distinct parties",
    caseNameMatches("Department of Labor v. Byrne", "Department of Justice v. Byrne"), false);
  invariant("abbreviation mapping does not defeat same-caption safety",
    caseNameMatches("Lawson v. PPG Architectural Finishes", "Lawson v. PPG Industries"), false);
  invariant("a reporter pin accepts the intended same-caption case", reporterCitationMatches("Davis v. United States, 512 U.S. 452 (1994)", "512 U.S. 452"), true);
  invariant("a reporter pin rejects a different same-caption case", reporterCitationMatches("Davis v. United States, 512 U.S. 452 (1994)", "589 U.S. 345"), false);
  invariant(
    "a reporter pin checks every provider-supplied parallel citation",
    reporterCitationMatches("Riley v. California, 573 U.S. 373 (2014)", ["134 S. Ct. 2473", "189 L. Ed. 2d 430", "573 U.S. 373"]),
    true,
  );
  invariant("federal appellate reporter pins are extracted", reporterCitationFromText("Range v. Attorney General, 124 F.4th 218 (3d Cir. 2024)"), "124 F.4th 218");
  invariant("state regional reporter pins are extracted", reporterCitationFromText("Quynn v. Hulsey, 310 Ga. 473, 850 S.E.2d 725 (2020)"), "310 Ga. 473");
  invariant("state court reporter pins are extracted", reporterCitationFromText("Lawson v. PPG, 12 Cal. 5th 703 (2022)"), "12 Cal. 5th 703");
  invariant("southern reporter pins are extracted", reporterCitationFromText("Fridman v. Safeco, 185 So. 3d 1214 (Fla. 2016)"), "185 So. 3d 1214");
  // Measured on the certification host: this parsed as nothing, so the
  // reporter-pinned lookup never ran for a published state appellate anchor and
  // the same-caption guard was silently absent.
  invariant("intermediate state reporter pins are extracted",
    reporterCitationFromText("Ververka v. Department of Veterans Affairs, 102 Cal. App. 5th 162 (2024)"), "102 Cal. App. 5th 162");
  invariant("New York reporter pins are extracted",
    reporterCitationFromText("Norcon Power Partners v. Niagara Mohawk, 92 N.Y.2d 458 (1998)"), "92 N.Y.2d 458");
  invariant("atlantic reporter pins are extracted",
    reporterCitationFromText("PNC Bank v. Kollas, 30 A.3d 540 (Pa. Super. 2011)"), "30 A.3d 540");

  group("case-name queries are built for recall, not precision");
  // Measured: `caseName:(ververka department veterans affairs)` returned zero
  // for an opinion CourtListener holds, because the caption is stored as
  // "Dept." and the field query needs every token present.
  invariant("a word the reporter abbreviates is kept out of the query",
    courtListenerCaseNameQuery("Ververka v Department of Veterans Affairs"),
    "caseName:(ververka veterans affairs)");
  invariant("caption furniture and stripped-possessive fragments are dropped",
    courtListenerCaseNameQuery("People ex rel Garcia Brower v Kolla s"),
    "caseName:(garcia brower kolla)");
  invariant("an ordinary caption keeps its distinctive parties",
    courtListenerCaseNameQuery("Riley v California"), "caseName:(riley california)");
  invariant(
    "same-caption docket pins are extracted",
    docketCitationFromText("Lawson v. PPG, No. 22-56114 (9th Cir. July 2, 2024)"),
    "22-56114",
  );
  invariant("a docket pin accepts the intended same-caption appeal", docketNumberMatches("22-56114", "No. 22-56114"), true);
  invariant("a docket pin rejects a different same-caption appeal", docketNumberMatches("22-56114", "19-55802"), false);
  invariant("a federal appellate pin rejects a superseded same-caption reporter", reporterCitationMatches("Range v. Attorney General, 124 F.4th 218 (3d Cir. 2024)", "69 F.4th 96"), false);
  invariant("a federal appellate pin accepts the current same-caption reporter", reporterCitationMatches("Range v. Attorney General, 124 F.4th 218 (3d Cir. 2024)", "124 F.4th 218"), true);
  invariant(
    "an explicit Third Circuit parenthetical yields the deciding court",
    courtFromCitationParenthetical("Range v. Attorney General, 124 F.4th 218 (3d Cir. 2024)"),
    "United States Court of Appeals for the Third Circuit",
  );
  invariant(
    "the same reporter series in the Fifth Circuit does not become Third Circuit authority",
    courtFromCitationParenthetical("Example v. United States, 124 F.4th 218 (5th Cir. 2024)"),
    "United States Court of Appeals for the Fifth Circuit",
  );
  invariant(
    "a federal reporter without a court parenthetical remains unknown",
    courtFromCitationParenthetical("Example v. United States, 124 F.4th 218 (2024)"),
    undefined,
  );
  invariant(
    // Intent unchanged: no reporter syntax in the discovery query. The literal
    // changed when the builder stopped ANDing caption furniture, which was
    // returning zero results for opinions CourtListener actually holds.
    "exact-case discovery keeps reporter syntax out of the CourtListener query",
    courtListenerCaseNameQuery("Riley v. California, 573 U.S. 373 (2014)"),
    "caseName:(riley california)",
  );
  invariant(
    "eCFR section XML becomes readable evidence without markup",
    extractCfrXmlText('<DIV8><HEAD>§ 1024.35 Error resolution.</HEAD><P>(a) Scope &amp; duties.</P></DIV8>'),
    "§ 1024.35 Error resolution. (a) Scope & duties.",
  );
  const observed429At = new Date("2026-08-11T12:00:00.000Z");
  const observed429 = observeCourtListenerRateLimit(new Response("secret body", {
    status: 429,
    headers: {
      "Retry-After": "120",
      "X-RateLimit-Limit": "300",
      "X-RateLimit-Remaining": "0",
      "X-RateLimit-Reset": "1786450320",
      "Authorization": "must-not-persist",
      "Set-Cookie": "must-not-persist",
      "X-Unrelated": "must-not-persist",
    },
  }), observed429At);
  invariant(
    "a CourtListener 429 persists only allowlisted rate-limit headers",
    observed429.headers,
    {
      "Retry-After": "120",
      "X-RateLimit-Limit": "300",
      "X-RateLimit-Remaining": "0",
      "X-RateLimit-Reset": "1786450320",
    },
  );
  invariant("a numeric Retry-After becomes an explicit wait", observed429.waitSeconds, 120);
  invariant("an epoch reset becomes UTC", observed429.resetAtUtc, "2026-08-11T12:12:00.000Z");
  invariant("remaining reset time is computed from observation UTC", observed429.remainingSeconds, 720);
  invariantTrue(
    "429 diagnostics contain neither response bodies nor sensitive headers",
    !/secret body|authorization|cookie|unrelated|must-not-persist/i.test(JSON.stringify(observed429)),
  );
  const durable429 = courtListenerErrorDetail(new Error(`CourtListener HTTP 429 — ${JSON.stringify(observed429)}`));
  invariantTrue("a persisted 429 receipt is not truncated", durable429.includes('"remainingSeconds":720'));
  invariantTrue(
    "the durable 429 receipt still contains only allowlisted diagnostics",
    !/secret body|authorization|cookie|unrelated|must-not-persist/i.test(durable429),
  );
  const absentReset = observeCourtListenerRateLimit(new Response(null, { status: 429 }), observed429At);
  invariant("a headerless 429 has no invented reset", absentReset.resetAtUtc, null);
  invariant("a headerless 429 has no invented wait", absentReset.waitSeconds, null);
  invariant("a headerless 429 says reset was not supplied", absentReset.detail, "reset not supplied by CourtListener");
  const standardReset = observeCourtListenerRateLimit(new Response(null, {
    status: 429,
    headers: { "RateLimit-Reset": "90" },
  }), observed429At);
  invariant("the standard reset-header equivalent is accepted as a delta", standardReset.resetAtUtc, "2026-08-11T12:01:30.000Z");
  const retryDate = observeCourtListenerRateLimit(new Response(null, {
    status: 429,
    headers: { "Retry-After": "Tue, 11 Aug 2026 12:03:00 GMT" },
  }), observed429At);
  invariant("an HTTP-date Retry-After becomes a UTC reset", retryDate.resetAtUtc, "2026-08-11T12:03:00.000Z");
  invariant("an HTTP-date Retry-After becomes an explicit wait", retryDate.waitSeconds, 180);
  const resetDate = observeCourtListenerRateLimit(new Response(null, {
    status: 429,
    headers: { "X-RateLimit-Reset": "Tue, 11 Aug 2026 12:04:00 GMT" },
  }), observed429At);
  invariant("an HTTP-date reset header becomes UTC", resetDate.resetAtUtc, "2026-08-11T12:04:00.000Z");
  invariant("an HTTP-date reset header exposes remaining seconds", resetDate.remainingSeconds, 240);
  const rateMetadata = deriveCourtListenerRateLimitMetadata(
    observed429At.getTime(),
    [observed429At.getTime() - 30_000, observed429At.getTime() - 10_000],
    [{ max: 2, windowMs: 60_000, label: "per-minute" }, { max: 3, windowMs: 86_400_000, label: "daily" }],
    observed429,
  );
  invariant("rate metadata exposes local usage", rateMetadata.local.windows[0].used, 2);
  invariant("rate metadata exposes the earliest local slot", rateMetadata.local.nextEligibleAtUtc, "2026-08-11T12:00:30.000Z");
  invariant("provider cooldown overrides an earlier local slot", rateMetadata.resumeAtUtc, "2026-08-11T12:12:00.000Z");
  invariant("rate metadata identifies the binding provider cooldown", rateMetadata.resumeReason, "provider-cooldown");
  const openRateMetadata = deriveCourtListenerRateLimitMetadata(
    observed429At.getTime(),
    [],
    [{ max: 2, windowMs: 60_000, label: "per-minute" }],
    null,
  );
  invariant("open capacity has no invented resume reason", openRateMetadata.resumeReason, null);
  invariant("open capacity has no invented resume time", openRateMetadata.resumeAtUtc, null);
  invariant(
    "a fresh process hydrates and obeys the persisted CourtListener cooldown",
    mergePersistedCourtListenerCooldown(observed429At.getTime(), rateMetadata),
    Date.parse("2026-08-11T12:12:00.000Z"),
  );
  invariant(
    "an older persisted receipt cannot shorten a stricter process-local cooldown",
    mergePersistedCourtListenerCooldown(Date.parse("2026-08-11T12:15:00.000Z"), rateMetadata),
    Date.parse("2026-08-11T12:15:00.000Z"),
  );
  invariantTrue("durable rate metadata contains no sensitive response data", !/secret body|authorization|cookie|unrelated|must-not-persist/i.test(JSON.stringify(rateMetadata)));
  const receiptWrite = courtListenerRateLimitMetadataWrite(observed429);
  invariant("the durable receipt persists computed remaining seconds", receiptWrite.values[6], 720);
  invariantTrue("the durable receipt write contains no sensitive response data", !/secret body|authorization|cookie|unrelated|must-not-persist/i.test(JSON.stringify(receiptWrite)));
  // CourtListener limits per minute, per hour AND per day, and its 429 never
  // says which window tripped — only a Retry-After, 38 seconds for one and 3704
  // for another. Concurrent requests can record both, so without this guard the
  // shortest receipt wins by arriving last and the next container hydrates a
  // cooldown that has no relation to the window actually blocking it.
  invariantTrue(
    "a live durable cooldown is never replaced by one that expires sooner",
    /where provider_rate_limit_metadata\.reset_at is null\s*or provider_rate_limit_metadata\.reset_at <= now\(\)\s*or \(excluded\.reset_at is not null and excluded\.reset_at > provider_rate_limit_metadata\.reset_at\)/.test(receiptWrite.text),
  );
  invariantTrue(
    "a receipt with no reset at all cannot displace a live cooldown",
    /excluded\.reset_at is not null and/.test(receiptWrite.text),
  );
  const courtListenerProviderSource = readFileSync(new URL("../../src/providers/courtlistener.ts", import.meta.url), "utf8");
  // Every CourtListener request now funnels through reserveAndFetch, which holds
  // the single raw fetch; courtListenerFetch calls it for the initial request
  // and the post-429 retry. One guarded fetch, reached from one guarded helper.
  const guardedEgress = /async function reserveAndFetch[\s\S]*?\n}\n\nfunction headers/.exec(courtListenerProviderSource)?.[0] ?? "";
  invariant(
    "the CourtListener provider has exactly one raw fetch call",
    [...courtListenerProviderSource.matchAll(/\bfetch\s*\(/g)].length,
    1,
  );
  invariant(
    "that raw fetch is inside the guarded reserve-and-fetch egress",
    [...guardedEgress.matchAll(/\bfetch\s*\(/g)].length,
    1,
  );
  invariantTrue(
    "the sole CourtListener egress hydrates required durable cooldown metadata before reserving",
    /courtListenerRateLimitMetadata\(RATE_WINDOWS, \{ required: Boolean\(process\.env\.DATABASE_URL\) \}\)[\s\S]*?await waitForProviderCooldown\(signal\);[\s\S]*?await limiter\.reserve\(signal\);[\s\S]*?fetch\(url,/.test(courtListenerProviderSource),
  );
  const attachmentSource = readFileSync(new URL("../../../../apps/web/lib/research/attachments.ts", import.meta.url), "utf8");
  const attachmentValidationSource = readFileSync(new URL("../../../../apps/web/lib/research/attachment-validation.ts", import.meta.url), "utf8");
  const attachmentRouteSource = readFileSync(new URL("../../../../apps/web/app/api/research/attachments/route.ts", import.meta.url), "utf8");
  const workerSource = readFileSync(new URL("../../../../apps/worker/src/index.ts", import.meta.url), "utf8");
  invariantTrue(
    "manual attachment cleanup deletes the private object before its durable pointer",
    /await store\.client\.send\(new DeleteObjectCommand[\s\S]{0,500}?await database\(\)\.query\([\s\S]{0,180}?delete from research_attachments/.test(attachmentSource),
  );
  invariantTrue(
    "expiry cleanup deletes the private object before its durable pointer",
    /await storage\.send\(new DeleteObjectCommand[\s\S]{0,250}?await database\(\)\.query\(`delete from research_attachments/.test(workerSource),
  );
  invariantTrue(
    "uploads create a one-hour cleanup pointer before sending private bytes",
    /insert into research_attachments[\s\S]{0,500}?interval '1 hour'[\s\S]{0,500}?await store\.client\.send\(new PutObjectCommand/.test(attachmentSource),
  );
  invariantTrue(
    "successful uploads promote retention only after the private object exists",
    /await store\.client\.send\(new PutObjectCommand[\s\S]{0,500}?update research_attachments set expires_at=now\(\) \+ interval '7 days'/.test(attachmentSource),
  );
  invariantTrue(
    "upload responses expose typed validation failures and generalise all other exceptions",
    /error instanceof AttachmentInputError[\s\S]{0,200}?The document could not be uploaded\.[\s\S]{0,100}?status: 500/.test(attachmentRouteSource),
  );
  invariantTrue(
    "DOCX uploads are bounded by central-directory expansion limits before parsing",
    /validateAttachmentKind\(file, buffer\)[\s\S]{0,120}?extractText\(kind, buffer\)/.test(attachmentSource) &&
      /if \(declared === 'docx'\) assertSafeDocxArchive\(Buffer\.from\(bytes\)\)/.test(attachmentValidationSource) &&
      /MAX_DOCX_EXPANDED_BYTES[\s\S]{0,6000}?expandedBytes > MAX_DOCX_EXPANDED_BYTES/.test(attachmentValidationSource),
  );
  invariant(
    "a multi-opinion cluster selects the operative lead even when a dissent is listed first",
    preferredOpinionText([
      { type: "040dissent", plain_text: "dissent-only analysis" },
      { type: "020lead", plain_text: "majority duty prejudice and remedy" },
    ]),
    "majority duty prejudice and remedy",
  );
  invariant(
    "a single untyped opinion remains unambiguous and usable",
    preferredOpinionText([{ plain_text: "single untyped operative opinion" }]),
    "single untyped operative opinion",
  );
  invariant(
    "ambiguous untyped multi-opinion clusters fail closed instead of selecting a long dissent",
    preferredOpinionText([{ plain_text: "short possible lead" }, { plain_text: "much longer possible dissent without role metadata" }]),
    "",
  );
  invariant(
    "CourtListener's historical unanimous-role spelling remains operative",
    preferredOpinionText([{ type: "040dissent", plain_text: "dissent" }, { type: "015unamimous", plain_text: "unanimous court opinion" }]),
    "unanimous court opinion",
  );
  group("durable authority receipts");
  invariant(
    "the PostgreSQL receipt adapter parameterizes every interpolation",
    compileAuthorityQuery(["select ", "::text, ", "::int"] as const, 2),
    "select $1::text, $2::int",
  );
  invariant(
    "CourtListener text is not warehoused across matters by default",
    authorityStoragePolicy("courtlistener"),
    { storagePermission: "metadata-only", reusePermission: "same-run" },
  );
  invariant(
    "official federal law can be retained in the canonical index",
    authorityStoragePolicy("govinfo"),
    { storagePermission: "full-text-and-derived", reusePermission: "cross-matter" },
  );
  const committed: string[] = [];
  await executeAuthorityIndexTransaction(
    {
      query: async (text: string) => {
        committed.push(text);
        return { rows: [] } as never;
      },
      release: () => committed.push("RELEASE"),
    },
    async (sql) => { await sql(["select 1"] as unknown as TemplateStringsArray); },
  );
  invariant(
    "a durable receipt transaction commits before releasing its connection",
    committed,
    ["BEGIN", "select 1", "COMMIT", "RELEASE"],
  );
  const rolledBack: string[] = [];
  await executeAuthorityIndexTransaction(
    {
      query: async (text: string) => {
        rolledBack.push(text);
        return { rows: [] } as never;
      },
      release: () => rolledBack.push("RELEASE"),
    },
    async () => { throw new Error("simulated receipt failure"); },
  ).catch(() => undefined);
  invariant(
    "a failed durable receipt rolls back before releasing its connection",
    rolledBack,
    ["BEGIN", "ROLLBACK", "RELEASE"],
  );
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
    "an incomplete Code reference is retained so its unresolved status can be disclosed",
    plan({ namedAuthorities: [{ citation: "the Bankruptcy Code", kind: "us-code", title: "11" }] })
      .namedAuthorities.length,
    1,
  );
  invariant(
    "a lawyer-supplied US case with an explicit identity is targetable",
    plan({ namedAuthorities: [{ citation: "Case v. Montana", kind: "us-case", caseName: "Case v. Montana" }] })
      .namedAuthorities.map((authority) => authority.caseName),
    ["Case v. Montana"],
  );
  invariant(
    "an incomplete case identity is retained for an unresolved outcome rather than guessed",
    plan({ namedAuthorities: [{ citation: "the emergency-aid case", kind: "us-case" }] })
      .namedAuthorities.length,
    1,
  );
  invariant(
    "an unsupported other authority is retained for an unresolved outcome",
    plan({ namedAuthorities: [{ citation: "Donoghue v Stevenson", kind: "other" }] })
      .namedAuthorities.length,
    1,
  );
  invariant(
    "duplicate supplied authorities are fetched only once",
    plan({ namedAuthorities: [
      { citation: "Case v. Montana", kind: "us-case", caseName: "Case v. Montana" },
      { citation: "CASE V MONTANA", kind: "us-case", caseName: "CASE V MONTANA" },
    ] }).namedAuthorities.length,
    1,
  );
  invariant(
    "one reporter citation is not fetched twice when captions differ only by a corporate suffix",
    plan({ namedAuthorities: [
      {
        citation: "Lewis v. Lewis & Clark Marine, Inc., 531 U.S. 438 (2001)",
        kind: "us-case",
        caseName: "Lewis v. Lewis & Clark Marine, Inc.",
      },
      {
        citation: "Lewis v. Lewis & Clark Marine, Inc., 531 U.S. 438 (2001)",
        kind: "us-case",
        caseName: "Lewis v. Lewis & Clark Marine",
      },
    ] }).namedAuthorities.length,
    1,
  );

  heading("Provider-load budget");
  group("budget");
  invariant("the ceiling is declared, not implicit", PROVIDER_SEARCH_BUDGET, 24);
  const longNamedSection = condenseLongSource(
    {
      ...EVIDENCE[0],
      type: "statute",
      textCompleteness: "full",
      retrievalMode: "targeted",
      excerpt: `${"opening servicing duty language. ".repeat(260)}${"pattern or practice damages attorney fees. ".repeat(80)}`,
    },
    ["pattern", "practice", "damages", "attorney", "fees"],
  );
  invariantTrue(
    "a directly named long Code section retains its later remedy subsection",
    longNamedSection.excerpt.includes("pattern or practice damages attorney fees"),
  );
  const longNamedRegulation = condenseLongSource(
    {
      ...EVIDENCE[0],
      type: "regulation",
      textCompleteness: "passage",
      retrievalMode: "targeted",
      excerpt: `${"opening definitions and error categories. ".repeat(220)}${"thirty day response reasonable investigation extension. ".repeat(80)}`,
    },
    ["response", "reasonable", "investigation", "extension"],
  );
  invariantTrue(
    "a directly named long regulation retains its later response subsection",
    longNamedRegulation.excerpt.includes("thirty day response reasonable investigation extension"),
  );
  const zeroOverlapRemedy = condenseLongSource(
    {
      ...EVIDENCE[0],
      type: "statute",
      textCompleteness: "full",
      retrievalMode: "targeted",
      excerpt: `${"servicing account allocation records. ".repeat(420)}${"actual damages additional award successful action costs. ".repeat(30)}`,
    },
    ["servicing", "account", "allocation", "records"],
  );
  invariantTrue(
    "a named provision keeps a trailing remedy subsection with no query-term overlap",
    zeroOverlapRemedy.excerpt.includes("actual damages additional award successful action costs"),
  );
  const interiorException = condenseLongSource(
    {
      ...EVIDENCE[0],
      type: "regulation",
      textCompleteness: "full",
      retrievalMode: "targeted",
      excerpt: `${"opening servicing account allocation. ".repeat(180)}${"this requirement does not apply unless written notice was received. ".repeat(24)}${"later servicing account allocation. ".repeat(220)}`,
    },
    ["servicing", "account", "allocation"],
  );
  invariantTrue(
    "a named provision keeps an interior no-keyword exception",
    interiorException.excerpt.includes("does not apply unless written notice was received"),
  );
  const collidingRentCap = condenseLongSource(
    {
      ...EVIDENCE[0],
      type: "statute",
      textCompleteness: "full",
      retrievalMode: "targeted",
      excerpt: `${"opening claim allowance procedure. ".repeat(180)}${"historical amendment note changed 15 percent in a prior version; limitation and defense commentary. ".repeat(55)}${"the claim of a lessor for damages resulting from termination of a lease is limited to the rent reserved by such lease, without acceleration, for the greater of one year, or 15 percent, not to exceed three years. ".repeat(8)}${"later exception remedy and liability provisions. ".repeat(180)}`,
    },
    ["lessor", "damages", "termination", "lease", "rent", "reserved", "15", "percent", "three", "years"],
  );
  invariantTrue(
    "a named long provision retains the operative rent-cap formula rather than only a colliding historical note",
    collidingRentCap.excerpt.includes("rent reserved by such lease"),
  );
  invariant(
    "condensed exact provisions are labelled as passages, not full text",
    interiorException.textCompleteness,
    "passage",
  );
  invariant(
    "the reviewed damages concept resolves to the companion Bankruptcy Code provision",
    authoritiesForConcepts(expandQuery("What is the landlord's rejection-damages calculation and cap?").concepts).map((authority) => authority.citation),
    // The SECTION, not the subsection. The lane fetches whole sections, so
    // citing § 502(b)(6) here would report a resolved authority the run never
    // held — see authoritiesForConcepts.
    [
      "11 U.S.C. § 502",
      "In re Andover Togs, Inc., 231 B.R. 521 (Bankr. S.D.N.Y. 1999)",
      "In re PPI Enterprises (U.S.), Inc., 324 F.3d 197 (3d Cir. 2003)",
      "In re El Toro Materials Co., 504 F.3d 978 (9th Cir. 2007)",
    ],
  );
  invariant(
    "the reviewed NI avoidance concept resolves to the governing Order provisions",
    authoritiesForConcepts(expandQuery("Northern Ireland transactions at an undervalue and wrongful trading").concepts).map((authority) => authority.citation),
    [
      "Insolvency Act 1986, s. 238",
      "Insolvency Act 1986, s. 214",
      "Insolvency (Northern Ireland) Order 1989, art. 202",
      "Insolvency (Northern Ireland) Order 1989, art. 203",
      "Insolvency (Northern Ireland) Order 1989, art. 204",
      "Insolvency (Northern Ireland) Order 1989, art. 205",
      "Insolvency (Northern Ireland) Order 1989, art. 178",
    ],
  );
  invariant(
    "UK latent-damage questions resolve to the contract, knowledge and longstop provisions",
    authoritiesForConcepts(expandQuery("English latent damage date-of-knowledge longstop and standstill agreement").concepts).map((authority) => authority.citation),
    [
      "Limitation Act 1980, s. 5",
      "Limitation Act 1980, s. 14A",
      "Limitation Act 1980, s. 14B",
      "Limitation Act 1980, s. 32",
    ],
  );
  invariant(
    "New York installment-sale questions resolve to the governing installment provision and buyer remedies",
    authoritiesForConcepts(expandQuery(
      "New York buyer faces recurring nonconforming installments, seeks to reject future installments and terminate after substantial impairment.",
      ["us"],
    ).concepts).map((authority) => authority.citation),
    [
      "N.Y. UCC Law § 1-303",
      "N.Y. UCC Law § 2-209",
      "N.Y. UCC Law § 2-508",
      "N.Y. UCC Law § 2-601",
      "N.Y. UCC Law § 2-602",
      "N.Y. UCC Law § 2-606",
      "N.Y. UCC Law § 2-607",
      "N.Y. UCC Law § 2-608",
      "N.Y. UCC Law § 2-609",
      "N.Y. UCC Law § 2-612",
      "N.Y. UCC Law § 2-711",
      "N.Y. UCC Law § 2-712",
      "N.Y. UCC Law § 2-713",
      "N.Y. UCC Law § 2-714",
      "N.Y. UCC Law § 2-715",
      "N.Y. UCC Law § 2-719",
      "Norcon Power Partners, L.P. v. Niagara Mohawk Power Corp., 92 N.Y.2d 458 (1998)",
    ],
  );
  const tupe = expandQuery(
    "A UK outgoing contractor dismissed assigned employees before a TUPE service-provision change; assess automatic unfair dismissal, the ETO defence, information and consultation, and tribunal deadlines.",
    ["uk"],
  );
  invariantTrue(
    "TUPE contractor-transfer questions activate the targeted statutory lane",
    tupe.concepts.includes("uk-tupe-service-transfer"),
  );
  invariant(
    "the TUPE lane names transfer, dismissal, consultation and remedy provisions",
    authoritiesForConcepts(tupe.concepts).map((authority) => authority.citation),
    [
      "Transfer of Undertakings (Protection of Employment) Regulations 2006, reg. 3",
      "Transfer of Undertakings (Protection of Employment) Regulations 2006, reg. 4",
      "Transfer of Undertakings (Protection of Employment) Regulations 2006, reg. 7",
      "Transfer of Undertakings (Protection of Employment) Regulations 2006, reg. 13",
      "Transfer of Undertakings (Protection of Employment) Regulations 2006, reg. 15",
    ],
  );
  const welshHousing = expandQuery(
    "A Welsh contract-holder received a section 173 notice after reporting damp; no written statement of the occupation contract was provided and the dwelling may be unfit for human habitation.",
    ["uk"],
  );
  invariantTrue(
    "Welsh occupation-contract disputes activate the Renting Homes statutory lane",
    welshHousing.concepts.includes("wales-renting-homes-possession"),
  );
  invariant(
    "the Welsh housing lane covers statement, condition, notice and retaliation provisions",
    authoritiesForConcepts(welshHousing.concepts).map((authority) => authority.citation),
    [
      "Renting Homes (Wales) Act 2016, s. 31",
      "Renting Homes (Wales) Act 2016, s. 35",
      "Renting Homes (Wales) Act 2016, s. 87",
      "Renting Homes (Wales) Act 2016, s. 91",
      "Renting Homes (Wales) Act 2016, s. 92",
      "Renting Homes (Wales) Act 2016, s. 173",
      "Renting Homes (Wales) Act 2016, s. 174",
      "Renting Homes (Wales) Act 2016, s. 175",
      "Renting Homes (Wales) Act 2016, Sch. 9A",
      "Renting Homes (Wales) Act 2016, s. 178",
      "Renting Homes (Wales) Act 2016, s. 217",
    ],
  );
  invariantTrue(
    "UK-only latent-damage vocabulary does not pollute a US matter",
    !expandQuery("latent damage date of knowledge", ["us"]).rankingTerms.some((term) =>
      term.toLowerCase().includes("limitation act 1980"),
    ),
  );
  invariant(
    "asylum filing-deadline questions resolve to the governing statute and regulation",
    authoritiesForConcepts(expandQuery("one-year filing deadline changed and extraordinary circumstances", ["us"]).concepts).map((authority) => authority.citation),
    ["8 U.S.C. § 1158", "8 C.F.R. § 1208.4"],
  );
  invariant(
    "California whistleblower questions resolve to governing text and reviewed Lawson applications",
    authoritiesForConcepts(expandQuery("California whistleblower sections 1102.5 and 1102.6", ["us"]).concepts).map((authority) => authority.citation),
    [
      "Cal. LAB § 1102.5",
      "Cal. LAB § 1102.6",
      "Lawson v. PPG Architectural Finishes, Inc., 503 P.3d 659 (Cal. 2022)",
      "People ex rel. Garcia-Brower v. Kolla's, Inc., 14 Cal. 5th 719 (2023)",
      "Ververka v. Department of Veterans Affairs, 102 Cal. App. 5th 162 (2024)",
      "Lawson v. PPG Architectural Finishes, Inc., No. 22-56114 (9th Cir. July 2, 2024)",
    ],
  );
  invariant(
    "California long-form Labor Code citations normalize to the corpus abbreviation",
    stateCitationNormCandidates("California Labor Code section 1102.5"),
    ["california labor code section 1102.5", "cal. lab § 1102.5"],
  );
  invariant(
    "only the reviewed Texas expert-report misclassification admits the reserved row",
    allowedStatusesForStateCitation("Tex. Civil Practice and Remedies Code § 74.351"),
    ["in_force", "reserved"],
  );
  invariant(
    "ordinary state citations retain the in-force-only rule",
    allowedStatusesForStateCitation("Tex. Civil Practice and Remedies Code § 74.251"),
    ["in_force"],
  );
  invariant(
    "Florida property-claim questions resolve to governing text and reviewed EUO authority",
    authoritiesForConcepts(expandQuery("Florida homeowner post-loss conditions examination under oath", ["us"]).concepts).map((authority) => authority.citation),
    [
      "Fla. Stat. § 627.70132",
      "Fla. Stat. § 627.70152",
      "Fla. Stat. § 95.11",
      "Nunez v. Universal Property & Casualty Insurance Co., No. 3D19-1614 (Fla. 3d DCA Mar. 10, 2021)",
      "American Integrity Insurance Co. v. Estrada, 276 So. 3d 905 (Fla. 3d DCA 2019)",
    ],
  );
  invariant(
    "Florida UM bad-faith questions resolve to coverage and bad-faith provisions",
    authoritiesForConcepts(expandQuery("Florida underinsured-motorist claim and later bad faith under Fridman", ["us"]).concepts).map((authority) => authority.citation),
    ["Fla. Stat. § 627.727", "Fla. Stat. § 624.155"],
  );
  invariant(
    "Texas DTPA questions resolve to governing text and reviewed Texas applications",
    authoritiesForConcepts(expandQuery("Texas consumers allege deceptive advertising under the DTPA", ["us"]).concepts).map((authority) => authority.citation),
    [
      "Tex. Business & Commerce Code § 17.45",
      "Tex. Business & Commerce Code § 17.46",
      "Tex. Business & Commerce Code § 17.49",
      "Tex. Business & Commerce Code § 17.50",
      "Tex. Business & Commerce Code § 17.505",
      "Doe v. Boys Clubs of Greater Dallas, Inc., 907 S.W.2d 472 (Tex. 1995)",
      "Falcon Enterprises, Inc. v. Sugar Creek Section 25, L.C., No. 14-97-00817-CV (Tex. App.—Houston [14th Dist.] Oct. 21, 1999)",
    ],
  );
  const texasMedical = expandQuery(
    "A Texas medical claim alleges a retained surgical sponge discovered six years later; assess Chapter 74 limitations, repose, presuit notice and the expert report prerequisite.",
    ["us"],
  );
  invariantTrue(
    "Texas medical-liability timing questions activate the Chapter 74 lane",
    texasMedical.concepts.includes("texas-healthcare-liability-timing"),
  );
  const fmla = expandQuery(
    "The employee alleges FMLA interference after medical leave restoration was denied.",
    ["us"],
  );
  const texasDigitalSuppression = expandQuery(
    "Suppression under the Fourth Amendment and Texas law, the statutory exclusionary rule, after the client said he might want to talk to a lawyer first.",
    ["us"],
  );
  invariantTrue(
    "Texas digital-suppression wording activates article 38.23",
    texasDigitalSuppression.concepts.includes("texas-exclusionary-rule"),
  );
  invariantTrue(
    "geofence facts activate the current digital-search lane",
    expandQuery("Challenge a phone search and separate geofence warrant.", ["us"]).concepts.includes("cellphone-search"),
  );
  invariant(
    "the digital-search lane names phone, location-history and current geofence authorities",
    authoritiesForConcepts(["cellphone-search"]).map((authority) => authority.citation),
    [
      "Riley v. California, 573 U.S. 373 (2014)",
      "Carpenter v. United States, 585 U.S. 296 (2018)",
      "Chatrie v. United States, 609 U.S. ___ (2026)",
      "United States v. Smith, 110 F.4th 817 (5th Cir. 2024)",
    ],
  );
  invariantTrue(
    "a tentative request to talk to a lawyer activates the interrogation lane",
    texasDigitalSuppression.concepts.includes("miranda-custodial"),
  );
  invariant(
    "the interrogation lane names the warning and ambiguous-invocation cases",
    authoritiesForConcepts(texasDigitalSuppression.concepts)
      .filter((authority) => authority.kind === "us-case")
      .map((authority) => authority.citation),
    [
      // Lane order, not importance: the Texas exclusionary-rule concept resolves
      // before the interrogation concept for this question.
      "Miles v. State, 241 S.W.3d 28 (Tex. Crim. App. 2007)",
      "Miranda v. Arizona, 384 U.S. 436 (1966)",
      "Davis v. United States, 512 U.S. 452 (1994)",
    ],
  );
  group("The model writes the query; distillation is the fallback");
  // Distillation reconstructs a query from the issue's prose with a stopword
  // list, and on a Fifth Circuit Daubert issue it produced "Daubert controlling
  // supreme court fifth circuit apply daubert expert testimony federal": five
  // slots of scaffolding, a court name the query was already filtered to, and
  // the doctrine twice. Alignment knows what the issue is about and has been
  // told what the index accepts, so its query leads.
  const authored = allocateIssueQueries([{
    id: "issue-1",
    question: "How has the Fifth Circuit evaluated differential etiology under Daubert?",
    material: true,
    searchQuery: '"differential etiology" AND (Daubert OR "Rule 702")',
  }], 1, ["us"]);
  invariantTrue("the case index gets the authored query",
    providerQuery("courtlistener", authored[0]!, "Fifth Circuit", ["us-fed"], "")
      .includes('"differential etiology" AND (Daubert OR "Rule 702")'));
  invariantTrue("…and it still gets the forum's court filter",
    /court_id:ca5/.test(providerQuery("courtlistener", authored[0]!, "Fifth Circuit", ["us-fed"], "")));
  // Written for a case index, and only a case index. Sent verbatim to eCFR on a
  // live run it answered HTTP 400, and the Federal Register returned nothing,
  // where the same issue as prose had returned results before.
  // Each index gets the query written for it. govinfo ORs its terms, so the
  // FLSA run's prose returned the Coast Guard's organisation statute among 45
  // results and nothing from 29 CFR part 541.
  const routed = allocateIssueQueries([{
    id: "issue-1",
    question: "What does the administrative exemption require?",
    material: true,
    searchQuery: '"administrative exemption" AND "salary basis"',
    statuteQuery: "29 CFR 541.200",
  }], 1, ["us"])[0]!;
  invariantTrue("the case index gets the case query",
    providerQuery("courtlistener", routed, "", ["us-fed"], "").includes('"administrative exemption"'));
  invariant("govinfo gets the statute query, not the case one",
    providerQuery("govinfo", routed, "", ["us-fed"], ""), "29 CFR 541.200");
  invariant("eCFR likewise", providerQuery("ecfr", routed, "", ["us-fed"], ""), "29 CFR 541.200");
  invariant("and the Federal Register", providerQuery("federalregister", routed, "", ["us-fed"], ""), "29 CFR 541.200");

  invariant("a statute repository gets prose, not boolean syntax",
    providerQuery("ecfr", authored[0]!, "Fifth Circuit", ["us-fed"], ""),
    "How has the Fifth Circuit evaluated differential etiology under Daubert?");
  invariantTrue("…and a regulation repository likewise",
    !providerQuery("federalregister", authored[0]!, "Fifth Circuit", ["us-fed"], "").includes('"'));

  const distilledOnly = allocateIssueQueries([{
    id: "issue-1",
    question: "How has the Fifth Circuit evaluated differential etiology under Daubert?",
    material: true,
  }], 1, ["us"]);
  invariantTrue("no authored query means the run still searches",
    (distilledOnly[0]?.query ?? "").length > 0);

  // Everything the model can get wrong must cost a worse query, never the issue.
  const failsOpen = (raw: unknown, why: string) => {
    const plan = validateAlignmentPlan({
      matterTitle: "T", understanding: "u", jurisdictions: ["us"], governingSystems: ["us-fed"],
      forum: null, suppliedFacts: [], assumptions: [], namedAuthorities: [],
      proposedIssues: [{ id: "issue-1", question: "Q?", material: true, rationale: "r", searchQuery: raw }],
      exclusions: [], ambiguities: [], recommendation: "proceed",
    });
    invariant(why, plan.proposedIssues[0]?.searchQuery, "");
  };
  failsOpen(undefined, "a missing query falls back to distillation");
  failsOpen(42, "a non-string query falls back");
  failsOpen('"unbalanced AND Daubert', "an unbalanced quote falls back rather than matching nothing");
  failsOpen('(Daubert AND "Rule 702"', "an unbalanced bracket falls back");

  // The application appends the court filter itself, so a filter the model
  // wrote as well would duplicate it or fight it.
  const stripped = validateAlignmentPlan({
    matterTitle: "T", understanding: "u", jurisdictions: ["us"], governingSystems: ["us-fed"],
    forum: null, suppliedFacts: [], assumptions: [], namedAuthorities: [],
    proposedIssues: [{
      id: "issue-1", question: "Q?", material: true, rationale: "r",
      searchQuery: 'court_id:ca5 AND "differential etiology"',
    }],
    exclusions: [], ambiguities: [], recommendation: "proceed",
  }).proposedIssues[0]?.searchQuery;
  invariantTrue("a field filter the model wrote is stripped, not obeyed",
    !/court_id/.test(stripped ?? "") && /"differential etiology"/.test(stripped ?? ""));

  group("A named doctrine reaches the repository");
  // Measured on a live New York run: the plan rewrote "Yellowstone injunction"
  // as "the requested injunctive relief", the phrase lexicon supplied the
  // GENERIC injunction standard instead, and the word Yellowstone never reached
  // CourtListener. 49 opinions came back, none on the doctrine, nothing
  // verified. The phrases are still right for matching a court stating the
  // test — they just cannot be the whole query.
  const yellowstoneIssue = {
    issueId: "issue-1",
    question: "What must a commercial tenant establish to obtain a Yellowstone injunction, and by when must the application be made?",
    query: "What must a commercial tenant establish to obtain a Yellowstone injunction, and by when must the application be made?",
  };
  const namedQuery = providerQuery("courtlistener", yellowstoneIssue, "New York", ["us-state"], "");
  invariantTrue("the doctrine's own name is searched for", /yellowstone/i.test(namedQuery));
  invariantTrue("…alongside the phrases that match a court stating the test",
    /serious question to be tried|irreparable harm/i.test(namedQuery));
  invariantTrue("…and the query is still fielded to the forum's courts",
    /court_id:ny/.test(namedQuery));

  // The plan can drop the name from one issue while the matter still carries
  // it. Before this, nothing downstream could recover it: query building saw
  // the issue alone.
  const strippedIssue = {
    issueId: "issue-2",
    question: "When must a commercial tenant apply for the requested relief in the sequence of an alleged default and a contractual opportunity to cure?",
    query: "When must a commercial tenant apply for the requested relief in the sequence of an alleged default and a contractual opportunity to cure?",
  };
  invariantTrue("a doctrine the plan dropped is recovered from the matter",
    /yellowstone/i.test(providerQuery("courtlistener", strippedIssue, "New York", ["us-state"],
      "Research New York law on Yellowstone injunctions sought by commercial tenants.")));
  invariantTrue("…and nothing is invented when the matter names no doctrine",
    !/yellowstone/i.test(providerQuery("courtlistener", strippedIssue, "New York", ["us-state"],
      "Research New York law on commercial lease disputes.")));
  // A jurisdiction is not a doctrine, and the sweep already fields its queries
  // to the forum's courts.
  invariantTrue("a state's name is never mistaken for a doctrine",
    !/"New"|"York"/.test(providerQuery("courtlistener", strippedIssue, "New York", ["us-state"],
      "Research New York law on commercial lease disputes in New York.")));

  const texasSpoliation = expandQuery(
    "Research Texas premises liability, spoliation after CCTV was overwritten, and comparative responsibility.",
    ["us"],
  );
  invariantTrue("Texas wording activates the reviewed spoliation lane", texasSpoliation.concepts.includes("texas-spoliation"));
  invariantTrue("Texas wording activates proportionate responsibility", texasSpoliation.concepts.includes("texas-proportionate-responsibility"));
  invariant(
    "Texas premises-spoliation questions retrieve notice and preservation authority",
    authoritiesForConcepts(texasSpoliation.concepts).map((authority) => authority.citation),
    // This list grew because the lanes it exercises did. The check has always
    // been named for notice AND preservation authority; it previously retrieved
    // only preservation, because no premises-liability lane existed to supply
    // the notice cases. Reece is seeded by both the spoliation and the premises
    // lane and now appears once, deduplicated, rather than spending a second
    // identity resolution on a case already resolved.
    //
    // Called WITHOUT a forum, which is the fail-open path: nothing is scoped
    // away, so the four New York and Second Circuit decisions from the generic
    // preservation lane are all still here. The scoped behaviour is the next
    // check; this one exists to prove that a run whose forum cannot be read
    // loses no authority.
    [
      "VOOM HD Holdings LLC v. EchoStar Satellite L.L.C., 93 A.D.3d 33 (1st Dep't 2012)",
      "Shamash v. David Bocchi Inc., 2023 NY Slip Op 03213 (1st Dep't 2023)",
      "Rossbach v. Montefiore Medical Center, 81 F.4th 124 (2d Cir. 2023)",
      "Klipsch Group, Inc. v. ePRO E-Commerce Ltd., 880 F.3d 620 (2d Cir. 2018)",
      "Keetch v. Kroger Co., 845 S.W.2d 262 (Tex. 1992)",
      "Corbin v. Safeway Stores, Inc., 648 S.W.2d 292 (Tex. 1983)",
      "Wal-Mart Stores, Inc. v. Gonzalez, 968 S.W.2d 934 (Tex. 1998)",
      "Wal-Mart Stores, Inc. v. Reece, 81 S.W.3d 812 (Tex. 2002)",
      "Tex. Civil Practice and Remedies Code § 33.001",
      "Tex. Civil Practice and Remedies Code § 33.003",
      "Tex. Civil Practice and Remedies Code § 33.013",
      "Tex. Civil Practice and Remedies Code § 41.0105",
      "Brookshire Brothers, Ltd. v. Aldridge, 438 S.W.3d 9 (Tex. 2014)",
    ],
  );
  // Same concepts, now told where the matter is. The generic lane's New York
  // seeds are declared as New York authority and drop out; the Second Circuit
  // pair reads FRCP 37(e), a national rule, and stays. Two identity
  // resolutions saved, and two Appellate Division cases kept out of a Texas
  // memo they were never authority for.
  const texasScoped = authoritiesForConcepts(
    texasSpoliation.concepts,
    "Texas district court. Research Texas premises liability, spoliation after CCTV was overwritten, and comparative responsibility.",
  ).map((authority) => authority.citation);
  invariantTrue(
    "a Texas forum drops the generic lane's New York preservation seeds",
    !texasScoped.some((citation) => citation.includes("VOOM")) &&
      !texasScoped.some((citation) => citation.includes("Shamash")),
  );
  invariantTrue(
    "…and keeps the Second Circuit's reading of the federal preservation rule",
    texasScoped.some((citation) => citation.includes("Rossbach")) &&
      texasScoped.some((citation) => citation.includes("Klipsch")),
  );
  invariantTrue(
    "…and keeps every Texas authority the matter actually turns on",
    ["Keetch", "Corbin", "Gonzalez", "Reece", "Brookshire"].every((name) =>
      texasScoped.some((citation) => citation.includes(name)),
    ),
  );
  invariant(
    "scoping costs exactly the two out-of-state seeds, not a general narrowing",
    authoritiesForConcepts(texasSpoliation.concepts).length - texasScoped.length,
    2,
  );

  const electronicPreservationAuthorities = authoritiesForConcepts([
    "electronic-evidence-preservation",
    "evidence-preservation-spoliation",
  ]).map((authority) => authority.citation);
  invariantTrue(
    "electronic preservation resolves named New York and Second Circuit doctrine anchors",
    electronicPreservationAuthorities.some((citation) => citation.includes("Shamash")) &&
      electronicPreservationAuthorities.some((citation) => citation.includes("Rossbach")) &&
      electronicPreservationAuthorities.some((citation) => citation.includes("Klipsch")),
  );
  const employeeSpeech = expandQuery(
    "Research First Amendment retaliation where a public employee spoke as an employee, qualified immunity, and municipal liability.",
    ["us"],
  );
  invariantTrue("public-employee retaliation activates the speech lane", employeeSpeech.concepts.includes("public-employee-speech-retaliation"));
  invariant(
    "the public-employee speech lane names merits, balancing, municipal-liability and immunity cases",
    authoritiesForConcepts(employeeSpeech.concepts).map((authority) => authority.citation),
    [
      "42 U.S.C. § 1983",
      "Garcetti v. Ceballos, 547 U.S. 410 (2006)",
      "Pickering v. Board of Education, 391 U.S. 563 (1968)",
      "Mt. Healthy City School District Board of Education v. Doyle, 429 U.S. 274 (1977)",
      "Lane v. Franks, 573 U.S. 228 (2014)",
      "Monell v. Department of Social Services, 436 U.S. 658 (1978)",
      "Harlow v. Fitzgerald, 457 U.S. 800 (1982)",
      "Mayhew v. Town of Smyrna, No. 16-5103 (6th Cir. May 11, 2017)",
      "Boulton v. Swanson, No. 14-2308 (6th Cir. July 29, 2015)",
      "DeCrane v. Eckart, No. 20-3620 (6th Cir. Sept. 1, 2021)",
    ],
  );
  invariantTrue(
    "FMLA restoration questions activate the federal family-leave lane",
    fmla.concepts.includes("federal-family-medical-leave"),
  );
  invariant(
    "The FMLA lane names statutory and regulatory restoration, defence, prohibition and remedy provisions",
    authoritiesForConcepts(fmla.concepts).map((authority) => authority.citation),
    [
      "29 U.S.C. § 2611",
      "29 U.S.C. § 2612",
      "29 U.S.C. § 2614",
      "29 U.S.C. § 2615",
      "29 U.S.C. § 2617",
      "29 C.F.R. § 825.214",
      "29 C.F.R. § 825.215",
      "29 C.F.R. § 825.216",
      "29 C.F.R. § 825.220",
      "Throneberry v. McGehee Desha County Hospital, 403 F.3d 972 (8th Cir. 2005)",
      "Kipp v. Missouri Highway & Transportation Commission, 280 F.3d 893 (8th Cir. 2002)",
    ],
  );
  const digitalAssets = expandQuery(
    "Recover a mistaken cryptoasset transfer sent to the wrong counterparty wallet.",
    ["uk"],
  );
  invariantTrue(
    "UK mistaken-cryptoasset questions activate the digital-property lane",
    digitalAssets.concepts.includes("uk-digital-assets-property"),
  );
  invariant(
    "The UK digital-property lane names the current primary property provision",
    authoritiesForConcepts(digitalAssets.concepts).map((authority) => authority.citation),
    ["Property (Digital Assets etc) Act 2025, s. 1"],
  );
  const crossborderAuthorities = authoritiesForConcepts(["uk-crossborder-contract-timebars"]);
  invariantTrue(
    "the intra-UK conflicts lane names retained Rome I governing-law provisions",
    ["art. 4", "art. 12", "art. 19", "art. 22"].every((article) =>
      crossborderAuthorities.some((authority) => authority.citation.includes("Rome I") && authority.citation.includes(article)),
    ),
  );
  invariantTrue(
    "the intra-UK conflicts lane names domestic jurisdiction-allocation provisions",
    crossborderAuthorities.some((authority) => authority.citation.includes("Judgments Act 1982, s. 16")) &&
      crossborderAuthorities.some((authority) =>
        authority.citation.includes("Judgments Act 1982, Sch. 4") && authority.provision === "Sch. 4"
      ),
  );
  invariant(
    "the Texas medical-liability lane names definition, notice, timing and expert-report provisions",
    authoritiesForConcepts(texasMedical.concepts).map((authority) => authority.citation),
    [
      "Tex. Civil Practice and Remedies Code § 74.001",
      "Tex. Civil Practice and Remedies Code § 74.051",
      "Tex. Civil Practice and Remedies Code § 74.052",
      "Tex. Civil Practice and Remedies Code § 74.251",
      "Tex. Civil Practice and Remedies Code § 74.351",
    ],
  );
  invariant(
    "post-Chevron APA questions resolve to the review statute and controlling case",
    authoritiesForConcepts(expandQuery("Administrative Procedure Act challenge after the end of Chevron deference and Loper Bright", ["us"]).concepts).map((authority) => authority.citation),
    APA_LANE_AUTHORITIES,
  );
  invariant(
    "Georgia trucking claims retrieve punitive, apportionment, and direct-negligence authority",
    authoritiesForConcepts(expandQuery("Georgia trucking punitive damages and direct-negligence claims after a respondeat superior admission", ["us"]).concepts).map((authority) => authority.citation),
    [
      "O.C.G.A. § 51-12-5.1",
      "O.C.G.A. § 51-12-33",
      "Quynn v. Hulsey, 310 Ga. 473, 850 S.E.2d 725 (2020)",
      "J.B. Hunt Transport, Inc. v. Bentley, 207 Ga. App. 250, 427 S.E.2d 499 (1992)",
      "Fowler v. Smith, 237 Ga. App. 841, 516 S.E.2d 845 (1999)",
    ],
  );
  invariant(
    "legacy Chevron formulations still trigger current-law retrieval",
    authoritiesForConcepts(expandQuery("Chevron U.S.A. requires deference at step two under the Chevron framework", ["us"]).concepts).map((authority) => authority.citation),
    APA_LANE_AUTHORITIES,
  );
  invariantTrue(
    "emergency-aid home entries use doctrine-specific search vocabulary",
    expandQuery("Police made a warrantless home entry during a welfare check under the emergency-aid doctrine", ["us"]).concepts.includes("warrantless-home-emergency-aid"),
  );
  invariant(
    "emergency-aid home entries target the independent Supreme Court doctrine line",
    authoritiesForConcepts(expandQuery("Police made a warrantless home entry during a welfare check under the emergency-aid doctrine", ["us"]).concepts).map((authority) => authority.citation),
    [
      "Brigham City v. Stuart, 547 U.S. 398 (2006)",
      "Michigan v. Fisher, 558 U.S. 45 (2009)",
      "Caniglia v. Strom, 593 U.S. 194 (2021)",
    ],
  );
  invariantTrue(
    "section 922(g)(1) as-applied challenges use the current circuit-conflict vocabulary",
    expandQuery("As-applied Second Amendment challenge to 18 U.S.C. § 922(g)(1) for a nonviolent predicate", ["us"]).concepts.includes("second-amendment-felon-possession"),
  );
  invariant(
    "section 922(g)(1) challenges target the statute and controlling modern framework",
    authoritiesForConcepts(expandQuery("As-applied Second Amendment challenge to 18 U.S.C. § 922(g)(1) for a nonviolent predicate", ["us"]).concepts).map((authority) => authority.citation),
    [
      "18 U.S.C. § 922",
      "Range v. Attorney General, 124 F.4th 218 (3d Cir. 2024)",
      "New York State Rifle & Pistol Association v. Bruen, 597 U.S. 1 (2022)",
      "United States v. Rahimi, 602 U.S. 680 (2024)",
      "United States v. Jackson, 110 F.4th 1120 (8th Cir. 2024)",
      "United States v. Duarte, 137 F.4th 743 (9th Cir. 2025) (en banc)",
    ],
  );
  invariantTrue("generated federal-firearm wording preserves the section 922 lane", expandQuery("What framework governs the federal firearm-possession charge?", ["us"]).concepts.includes("second-amendment-felon-possession"));
  invariantTrue("Lawson issue wording preserves the California whistleblower lane", expandQuery("What did the Lawson decision hold?", ["us"]).concepts.includes("california-whistleblower-retaliation"));
  invariantTrue("generated UM-claim wording preserves the Florida bad-faith lane", expandQuery("What is the current Florida framework for a UM claim?", ["us"]).concepts.includes("florida-um-bad-faith"));
  invariantTrue("generated citizen-speech wording preserves the public-employee lane", expandQuery("Is the inspector's statement protected citizen speech?", ["us"]).concepts.includes("public-employee-speech-retaliation"));
  invariant(
    "Montana outfitter discipline preserves the statutory framework despite the ARM gap",
    authoritiesForConcepts(expandQuery("Montana outfitter licensing sanction, administrative rules, contested case, and judicial review", ["us"]).concepts).map((authority) => authority.citation),
    [
      "Mont. Code Ann. § 37-47-201",
      "Mont. Code Ann. § 37-47-341",
      "Mont. Code Ann. § 2-4-631",
      "Mont. Code Ann. § 2-4-702",
      "Mont. Code Ann. § 2-4-704",
    ],
  );
  invariantTrue(
    "Washington no-misuse data exposure uses injury and persuasive-authority vocabulary",
    expandQuery("Washington consumers whose data was exposed without documented misuse assert negligence for data mishandling", ["us"]).concepts.includes("washington-data-exposure-negligence"),
  );
  invariantTrue(
    "Colorado construction delay disputes use cure, liquidated-damages, and backcharge vocabulary",
    expandQuery("Denver developer seeks Colorado law on termination for delay, a time-of-the-essence clause, liquidated damages, cure, and payment withholding", ["us"]).concepts.includes("colorado-construction-delay-remedies"),
  );
  invariant(
    "freight-broker negligence retrieves the governing FAAAA provision and controlling Ninth Circuit case",
    authoritiesForConcepts(expandQuery("Ninth Circuit freight broker negligence for unsafe carrier selection and preemption", ["us"]).concepts).map((authority) => authority.citation),
    [
      "49 U.S.C. § 14501",
      "Miller v. C.H. Robinson Worldwide, Inc., 976 F.3d 1016 (9th Cir. 2020)",
    ],
  );
  invariant(
    "Texas theft immigration questions retrieve the removal ground and state offense text",
    authoritiesForConcepts(expandQuery("Texas state-jail felony theft, crime involving moral turpitude, and aggravated-felony theft", ["us"]).concepts).map((authority) => authority.citation),
    [
      "8 U.S.C. § 1101",
      "8 U.S.C. § 1182",
      "8 U.S.C. § 1227",
      "Tex. Penal Code § 31.03",
      "Monteon-Camargo v. Barr, 918 F.3d 423 (5th Cir. 2019)",
      "Amouzadeh v. Winfrey, 467 F.3d 451 (5th Cir. 2006)",
      "Bianco v. Holder, 624 F.3d 265 (5th Cir. 2010)",
      "Gonzales v. Duenas-Alvarez, 549 U.S. 183 (2007)",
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
  // The budget narrowing a sweep is one way to reach a false `empty`. Query
  // PHRASING is the other, and it bites exactly when the budget guarantee above
  // succeeds: `searchQueries` returns the raw question first and the distilled
  // legal vocabulary after it, so once a matter has as many issues as slots,
  // round 0 spends every slot on unedited prose and a keyword index finds
  // nothing. Measured on dev-07 — five natural-language questions to
  // CourtListener, `found: 0`, recorded `empty`; the same matter with the
  // distilled phrasing present found 8.
  invariant(
    "the raw question is what an unmatched issue falls back to",
    searchQueries({ original: "raw question", phrases: ["\"distilled phrase\""], rankingTerms: [], terms: [], concepts: [] }, 3)[0],
    "raw question",
  );
  invariant(
    "…and the distilled phrasing sorts after it, so round 0 never reaches it",
    searchQueries({ original: "raw question", phrases: ["\"distilled phrase\""], rankingTerms: [], terms: [], concepts: [] }, 3)[1],
    "\"distilled phrase\"",
  );
  const engineSource = readFileSync(new URL("../../src/engine.ts", import.meta.url), "utf8");
  invariantTrue(
    "the matter's distilled phrasing is issued always, not only when a slot is spare",
    /const contextQuery = contextQueries\[1\] \?\? contextQueries\[0\];[\s\S]{0,1800}?if \(contextQuery && !allocatedUnits\.some\(\(unit\) => unit\.query === contextQuery\)\) \{/.test(engineSource),
  );
  invariantTrue(
    "no spare-slot gate stands between the allocation and that phrasing",
    !/const allocatedUnits = \[\.\.\.guaranteed\];\s*if \(allocatedUnits\.length < querySlots\)/.test(engineSource),
  );
  // Ten scenarios starved by the August rate-limit overruns were skipped as
  // "current artifact reused" for six days, because the reuse gate asked only
  // whether a packet was CURRENT and never whether the run behind it could
  // reach the repositories at all.
  const readinessSource = readFileSync(new URL("./readiness.ts", import.meta.url), "utf8");
  invariantTrue(
    "a saved packet with a failed sweep is never reused as a finding",
    /sweep\?\.status === "error"[\s\S]{0,400}?starvedSweeps\.length === 0 &&\s*existing\.setVersion === set\.setVersion/.test(readinessSource),
  );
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
  const fmlaCourtQuery = providerQuery(
    "courtlistener",
    {
      issueId: "fmla-restoration",
      question: "What facts govern FMLA restoration when a role is restructured during protected leave?",
      query: "What facts govern FMLA restoration when a role is restructured during protected leave?",
    },
    "D. Minnesota / Eighth Circuit",
    ["us-fed"],
  );
  invariantTrue(
    "federal CourtListener searches use reviewed legal phrases instead of whole alignment questions",
    fmlaCourtQuery.includes('"Family and Medical Leave Act restoration equivalent position"') &&
      !fmlaCourtQuery.includes("What facts govern"),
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
  const californiaWhistleblowerIssue = "Under the California whistleblower provision, do reports of forklift-safety violations to Cal/OSHA and a site director constitute protected activity?";
  invariantTrue(
    "the California whistleblower statute responds despite ordinary inflectional wording differences",
    sourceRespondsToIssue(
      {
        ...EVIDENCE[0],
        jurisdiction: "us",
        citation: "Cal. LAB § 1102.5",
        title: "Section 1102.5",
        excerpt: "An employer shall not retaliate against an employee for disclosing information to a government agency or a person with authority over the employee if the employee reasonably believes the information discloses a violation of a state or federal statute, rule, or regulation.",
      },
      californiaWhistleblowerIssue,
    ),
  );
  invariantTrue(
    "an unrelated water regulation cannot satisfy the California whistleblower issue",
    !sourceRespondsToIssue(
      {
        ...EVIDENCE[0],
        jurisdiction: "us",
        citation: "5 CCR 1002-93",
        title: "Colorado impaired waters list",
        excerpt: "This regulation establishes a list of water-quality-limited segments requiring total maximum daily loads.",
      },
      californiaWhistleblowerIssue,
    ),
  );
  invariantTrue(
    "generic clear-and-convincing language cannot replace a numbered California anchor",
    !sourceRespondsToIssue(
      {
        ...EVIDENCE[0],
        jurisdiction: "us",
        citation: "Tenn. Code Ann. § 36-6-101",
        title: "Custody of a minor child",
        excerpt: "The court may determine custody unless clear and convincing evidence establishes that the presumption is rebutted.",
      },
      californiaWhistleblowerIssue,
    ),
  );
  invariantTrue(
    "matter context resolves an abbreviated California burden-framework subissue",
    sourceRespondsToIssue(
      {
        ...EVIDENCE[0],
        jurisdiction: "us",
        citation: "Cal. LAB § 1102.6",
        title: "Section 1102.6",
        excerpt: "Once protected activity is shown by a preponderance to be a contributing factor, the employer must prove by clear and convincing evidence that the action would have occurred for legitimate independent reasons.",
      },
      "What evidentiary showing applies under the identified burden framework?",
      "California whistleblower retaliation under Labor Code sections 1102.5 and 1102.6.",
    ),
  );
  invariantTrue(
    "matter context does not allocate the burden statute to a remedies-only subissue",
    !sourceRespondsToIssue(
      {
        ...EVIDENCE[0],
        jurisdiction: "us",
        citation: "Cal. LAB § 1102.6",
        title: "Section 1102.6",
        excerpt: "Once protected activity is shown by a preponderance to be a contributing factor, the employer must prove by clear and convincing evidence that the action would have occurred for legitimate independent reasons.",
      },
      "What monetary, equitable, and penalty remedies may be available and what limits recovery?",
      "California whistleblower retaliation under Labor Code sections 1102.5 and 1102.6.",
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
  invariant(
    "one marginal substantive authority is thin rather than covered",
    classifyIssueCoverage({ issuedQueries: 1, sourceCount: 1, usableSourceCount: 1, providerDegraded: false }),
    "thin",
  );
  invariant(
    "two substantive authorities pass only when attempted providers are healthy",
    classifyIssueCoverage({ issuedQueries: 1, sourceCount: 2, usableSourceCount: 2, providerDegraded: false }),
    "covered",
  );
  invariant(
    "provider timeout prevents a clean coverage label despite evidence",
    classifyIssueCoverage({ issuedQueries: 1, sourceCount: 3, usableSourceCount: 3, providerDegraded: true }),
    "thin",
  );
  invariant(
    "provider timeout without evidence reports provider failure",
    classifyIssueCoverage({ issuedQueries: 1, sourceCount: 0, usableSourceCount: 0, providerDegraded: true }),
    "provider-failed",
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
    "New York state matters retain the indexed state-law corpus and all US case law",
    providerAppliesToSystems("openuslaw", ["us-state"]) &&
      providerAppliesToSystems("courtlistener", ["us-state"]),
  );
  invariantTrue(
    "partial synthesis keeps independently covered work when another issue is unavailable",
    hasAnyIssueReadyForSynthesis([
      { issueId: "covered", question: "supported issue", queries: ["query"], sourceIds: ["source"], usableSourceIds: ["source"], status: "covered" },
      { issueId: "gap", question: "unsupported issue", queries: ["query"], sourceIds: [], usableSourceIds: [], status: "uncovered" },
    ]),
  );
  invariantTrue(
    "S.D.N.Y. federal matters skip the state-only corpus",
    !providerAppliesToSystems("openuslaw", ["us-fed"]) &&
      providerAppliesToSystems("govinfo", ["us-fed"]),
  );
  invariantTrue(
    "New York customer-relationship issues expand beyond generic non-compete language",
    expandQuery(
      "Are the customer relationships, confidential information, and salesperson knowledge protectable?",
      ["us"],
    ).concepts.includes("confidential-information-customer-relationships"),
  );
  const texasAdmin = expandQuery(
    "Under the Texas APA, what motion for rehearing and substantial-evidence review rules apply after a SOAH hearing?",
    ["us"],
  );
  invariantTrue(
    "Texas administrative-review questions activate their targeted doctrine lane",
    texasAdmin.concepts.includes("texas-administrative-review"),
  );
  invariant(
    "the Texas administrative-review lane names the governing statutory chain",
    authoritiesForConcepts(texasAdmin.concepts).map((authority) => authority.citation),
    [
      "Tex. Occupations Code § 301.458",
      "Tex. Government Code § 2001.058",
      "Tex. Government Code § 2001.145",
      "Tex. Government Code § 2001.146",
      "Tex. Government Code § 2001.171",
      "Tex. Government Code § 2001.174",
      "Tex. Government Code § 2001.176",
    ],
  );
  const georgiaPunitives = expandQuery(
    "Research Georgia trucking punitive damages, the punitive-damages cap, and an admitted respondeat superior defence.",
    ["us"],
  );
  invariantTrue(
    "Georgia trucking punitive-damages questions activate the targeted statute lane",
    georgiaPunitives.concepts.includes("georgia-trucking-punitives"),
  );
  invariant(
    "the Georgia punitive-damages lane names the governing provision, apportionment rule, and controlling case",
    authoritiesForConcepts(georgiaPunitives.concepts).map((authority) => authority.citation),
    [
      "O.C.G.A. § 51-12-5.1",
      "O.C.G.A. § 51-12-33",
      "Quynn v. Hulsey, 310 Ga. 473, 850 S.E.2d 725 (2020)",
      "J.B. Hunt Transport, Inc. v. Bentley, 207 Ga. App. 250, 427 S.E.2d 499 (1992)",
      "Fowler v. Smith, 237 Ga. App. 841, 516 S.E.2d 845 (1999)",
    ],
  );
  invariant(
    "a flattened state-corpus storage key displays the official decimal section number",
    canonicalStateCitation(
      "O.C.G.A. § 51-12-5-1",
      "Georgia Code Title 51. Torts § 51-12-5.1",
    ),
    "O.C.G.A. § 51-12-5.1",
  );
  const employmentDeadline = expandQuery(
    "What limitation periods and causation questions govern a transfer-related dismissal and its damages?",
    ["uk"],
  );
  invariantTrue(
    "employment deadlines do not inject tort duty or contract-remoteness vocabulary",
    !employmentDeadline.concepts.includes("negligence-duty") &&
      !employmentDeadline.concepts.includes("damages-remoteness") &&
      !employmentDeadline.phrases.includes("accrual of the cause of action"),
    employmentDeadline.concepts.join(", "),
  );
  invariantTrue(
    "an actual negligence issue still expands into duty-of-care vocabulary",
    expandQuery(
      "Does the defendant owe a duty of care in negligence and what standard of care applies?",
      ["uk"],
    ).concepts.includes("negligence-duty"),
  );
  invariantTrue(
    "an actual contract-remoteness issue still expands into contemplation and mitigation vocabulary",
    expandQuery(
      "Are the claimed consequential losses too remote or outside the parties' expectation loss?",
      ["uk"],
    ).concepts.includes("damages-remoteness"),
  );
  invariant(
    "A parallel Delaware and California matter searches both state corpora in forum order",
    stateCodesOf("Delaware Court of Chancery; parallel proceedings in California"),
    ["de", "ca"],
  );
  const mixedForumQuery = providerQuery(
    "courtlistener",
    { issueId: "phone", question: "cellphone search", query: "cellphone warrant" },
    "Texas state courts, Travis County / Supreme Court of the United States",
    ["us-state", "us-fed"],
  );
  invariantTrue(
    "A mixed Texas criminal search includes the Court of Criminal Appeals and SCOTUS",
    mixedForumQuery.includes("court_id:texcrimapp") && mixedForumQuery.includes("court_id:scotus"),
    mixedForumQuery,
  );
  invariantTrue(
    "personal-device preservation expands into CourtListener-ready ESI vocabulary",
    expandQuery(
      "When does a preservation notice reach work-related messages on an employee-owned personal phone?",
      ["us"],
    ).concepts.includes("electronic-evidence-preservation"),
  );
  const inferredNewYorkQuery = providerQuery(
    "courtlistener",
    { issueId: "ny-advisory", question: "How do New York courts and SDNY or EDNY assess preservation control?", query: "preservation control" },
    "",
    ["us-state", "us-fed"],
  );
  invariantTrue(
    "An advisory issue infers the expressly requested New York hierarchy without inventing a pending forum",
    inferredNewYorkQuery.includes("court_id:ca2") && inferredNewYorkQuery.includes("court_id:nyappdiv"),
    inferredNewYorkQuery,
  );
  const parallelForumQuery = providerQuery(
    "courtlistener",
    { issueId: "covenant", question: "restrictive covenant", query: "restrictive covenant" },
    "Delaware Court of Chancery; parallel proceedings in California",
    ["us-state", "us-fed"],
  );
  invariantTrue(
    "A parallel-forum case search includes Delaware Chancery and California appellate courts",
    parallelForumQuery.includes("court_id:delch") && parallelForumQuery.includes("court_id:calctapp"),
    parallelForumQuery,
  );
  invariantTrue(
    "A long CourtListener search snippet remains metadata rather than evidence",
    !isSubstantive({ ...EVIDENCE[0], provider: "courtlistener", excerpt: "x".repeat(1_000), textCompleteness: "snippet" }),
  );
  const propositionFindings = [
    { text: "Rule", sourceIds: ["s1"], adverse: false, issueId: "i1", propositionKind: "governing-rule" as const },
    { text: "Application", sourceIds: ["s2"], adverse: false, issueId: "i1", propositionKind: "application" as const },
  ];
  const propositionIssue = [{
    issueId: "i1", question: "issue", queries: ["q"], sourceIds: ["s1", "s2"], usableSourceIds: ["s1", "s2"], status: "covered" as const,
  }];
  const structuralCoverage = assessPropositionCoverage(propositionFindings, propositionIssue);
  invariant("Complete model labels are provisional before independent verification", structuralCoverage[0]?.state, "provisional");
  invariant(
    "Independent support for every required proposition promotes the issue",
    applyPropositionVerification(structuralCoverage, propositionFindings, [
      { index: 0, supported: true, reason: "supported", supportingQuote: "Rule" },
      { index: 1, supported: true, reason: "supported", supportingQuote: "Application" },
    ], true)[0]?.state,
    "passage-supported",
  );
  invariant(
    "One unsupported required proposition fails the issue gate",
    applyPropositionVerification(structuralCoverage, propositionFindings, [
      { index: 0, supported: true, reason: "supported", supportingQuote: "Rule" },
      { index: 1, supported: false, reason: "not entailed", supportingQuote: "" },
    ], true)[0]?.state,
    "incomplete",
  );
  const snippetOnly = { ...EVIDENCE[0], id: "snippet", provider: "courtlistener" as const, excerpt: "Memorized holding language", textCompleteness: "snippet" as const };
  invariant(
    "A verifier cannot ground a proposition in CourtListener snippet metadata",
    groundPropositionChecks(
      [{ index: 0, supported: true, reason: "model said yes", supportingQuote: "Memorized holding language" }],
      [{ text: "Holding", sourceIds: ["snippet"], adverse: false }],
      [snippetOnly],
    )[0]?.supported,
    false,
  );
  invariant(
    "A verifier Boolean without an exact evidence span fails mechanical grounding",
    groundPropositionChecks(
      [{ index: 0, supported: true, reason: "model said yes", supportingQuote: "not in evidence" }],
      [{ text: "Rule", sourceIds: [EVIDENCE[0].id], adverse: false }],
      [EVIDENCE[0]],
    )[0]?.supported,
    false,
  );
  invariant(
    "Formatting-only line breaks do not invalidate a contiguous evidence quotation",
    groundPropositionChecks(
      [{ index: 0, supported: true, reason: "supported", supportingQuote: "Rule text continued" }],
      [{ text: "Rule", sourceIds: [EVIDENCE[0].id], adverse: false, propositionKind: "governing-rule" }],
      [{ ...EVIDENCE[0], excerpt: `Rule text\n  continued ${"x".repeat(150)}` }],
    )[0]?.supported,
    true,
  );
  invariant(
    "Whitespace tolerance does not accept changed quotation words",
    groundPropositionChecks(
      [{ index: 0, supported: true, reason: "supported", supportingQuote: "Rule text altered" }],
      [{ text: "Rule", sourceIds: [EVIDENCE[0].id], adverse: false, propositionKind: "governing-rule" }],
      [{ ...EVIDENCE[0], excerpt: `Rule text\n  continued ${"x".repeat(150)}` }],
    )[0]?.supported,
    false,
  );
  invariant(
    "Repository-escaped line breaks match real quotation line breaks",
    groundPropositionChecks(
      [{ index: 0, supported: true, reason: "supported", supportingQuote: "Rule text\ncontinued" }],
      [{ text: "Rule", sourceIds: [EVIDENCE[0].id], adverse: false, propositionKind: "governing-rule" }],
      [{ ...EVIDENCE[0], excerpt: `Rule text\\ncontinued ${"x".repeat(150)}` }],
    )[0]?.supported,
    true,
  );
  invariant(
    "A supported research-record uncertainty requires no fabricated authority quote",
    groundPropositionChecks(
      [{ index: 0, supported: true, reason: "inventory confirms the gap", supportingQuote: "" }],
      [{ text: "No state statute was retrieved.", sourceIds: [EVIDENCE[0].id], adverse: false, propositionKind: "uncertainty" }],
      [EVIDENCE[0]],
    )[0]?.supported,
    true,
  );
  invariant(
    "A research-record uncertainty cannot masquerade as an authority quotation",
    groundPropositionChecks(
      [{ index: 0, supported: true, reason: "model said yes", supportingQuote: EVIDENCE[0].excerpt.slice(0, 20) }],
      [{ text: "No state statute was retrieved.", sourceIds: [EVIDENCE[0].id], adverse: false, propositionKind: "uncertainty" }],
      [EVIDENCE[0]],
    )[0]?.supported,
    false,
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

  try {
    const tupe3 = await fetchUkProvision(
      "Transfer of Undertakings (Protection of Employment) Regulations 2006",
      "3",
    );
    observed("TUPE regulation 3 resolves by its verified SI identifier", tupe3?.citation,
      "Transfer of Undertakings (Protection of Employment) Regulations 2006, reg. 3");
    observed("…and carries evidence-grade provision text", (tupe3?.excerpt.length ?? 0) > 500, true);
    const tupe15 = await fetchUkProvision(
      "Transfer of Undertakings (Protection of Employment) Regulations 2006",
      "15",
    );
    invariantTrue(
      "a targeted long provision retains its later tribunal time-limit subsection",
      /tribunal before the end of the period of three months/i.test(tupe15?.excerpt ?? ""),
    );
  } catch (err) {
    observed("TUPE provision endpoint reachable", (err as Error).message, "ok");
  }

  try {
    const hra10 = await fetchUkProvision("Human Rights Act 1998", "Sch. 1 art. 10");
    observed("HRA Schedule 1 Article 10 resolves to its exact domestic text", hra10?.citation,
      "Human Rights Act 1998, Sch. 1, art. 10");
    invariantTrue("…and retains the necessity qualifications", /necessary in a democratic society/i.test(hra10?.excerpt ?? ""));
    const hra11 = await fetchUkProvision("Human Rights Act 1998", "Sch. 1 art. 11");
    observed("HRA Schedule 1 Article 11 resolves to its exact domestic text", hra11?.citation,
      "Human Rights Act 1998, Sch. 1, art. 11");
    invariantTrue("…and retains peaceful assembly", /freedom of peaceful assembly/i.test(hra11?.excerpt ?? ""));
  } catch (err) {
    observed("HRA Schedule 1 article endpoints reachable", (err as Error).message, "ok");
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
  const incompleteCase = await fetchNamedAuthorities(
    [{ citation: "the emergency-aid case from the Supreme Court a few years back", kind: "us-case" }],
    ["us"],
  );
  invariant("an incomplete supplied case makes no provider calls", incompleteCase.calls, 0);
  invariant("an incomplete supplied case produces no evidence source", incompleteCase.sources.length, 0);
  invariant("an incomplete supplied case is visibly unresolved", incompleteCase.outcomes, [{
    citation: "the emergency-aid case from the Supreme Court a few years back",
    resolved: false,
    detail: "the supplied citation is insufficient to verify against an approved repository; no authority was guessed",
  }]);
  const incompleteStateLaw = await fetchNamedAuthorities(
    [{ citation: "the Texas premises statute", kind: "us-state" }],
    ["us"],
  );
  invariant("an incomplete supplied state-law lead makes no provider calls", incompleteStateLaw.calls, 0);
  invariant("an incomplete supplied state-law lead produces no evidence source", incompleteStateLaw.sources.length, 0);
  invariant("an incomplete supplied state-law lead is visibly unresolved", incompleteStateLaw.outcomes[0]?.resolved, false);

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
