// The mandatory closing caveat: complete in wording, final in placement, in
// every export flavour. The runbook has claimed this coverage since before the
// check existed; as of 2026-08-10 this file makes the claim true.

import {
  MANDATORY_CAVEAT,
  caveatComplete,
  claimsCompleteness,
  endsWithMandatoryCaveat,
} from "../../src/caveat";
import { memoToDocument, prepareMemo } from "../../src/citation";
import type { LegalSource, Memo } from "../../src/types";
import { group, heading, invariantTrue } from "./harness";

const SOURCE: LegalSource = {
  id: "cl-caveat-fixture",
  provider: "courtlistener",
  jurisdiction: "us",
  type: "case",
  title: "Fixture v. Placement",
  citation: "123 F.4th 456 (9th Cir. 2024)",
  court: "United States Court of Appeals for the Ninth Circuit",
  date: "2024-05-01",
  url: "https://example.invalid/fixture",
  excerpt: "A fixture opinion long enough to be substantive for this check. ".repeat(4),
};

const MEMO: Memo = {
  title: "Caveat placement fixture",
  paragraphs: [[{ text: "The rule is settled for fixtures.", sourceIds: [SOURCE.id] }]],
};

export async function run(): Promise<void> {
  heading("Mandatory caveat — wording and final placement");

  group("canonical wording");
  invariantTrue(
    "the canonical caveat states every required proposition",
    caveatComplete(MANDATORY_CAVEAT),
  );
  invariantTrue(
    "a caveat missing a required proposition is incomplete",
    !caveatComplete(MANDATORY_CAVEAT.replace(/does not certify[^.]+\./, "")),
  );

  group("export placement");
  const prepared = prepareMemo(MEMO, [SOURCE]);
  const plain = memoToDocument(prepared, { title: "Fixture", meta: "meta line" });
  invariantTrue("the plain-text export ends with the caveat", endsWithMandatoryCaveat(plain.text));
  invariantTrue(
    "the HTML export carries the caveat after the notices",
    plain.html.replace(/<[^>]+>/g, "\n").trimEnd().endsWith(MANDATORY_CAVEAT),
  );

  const withNotices = memoToDocument(prepared, {
    title: "Fixture",
    meta: "meta line",
    attributions: ["Contains public sector information licensed under the OGL v3.0."],
  });
  invariantTrue(
    "licence notices do not displace the caveat from final position (text)",
    endsWithMandatoryCaveat(withNotices.text),
  );
  invariantTrue(
    "licence notices do not displace the caveat from final position (html)",
    withNotices.html.replace(/<[^>]+>/g, "\n").trimEnd().endsWith(MANDATORY_CAVEAT),
  );

  group("completeness claims — and the caveat that denies one");
  // Regression: the caveat says "does not certify that research is complete",
  // so a naive scan of a delivered memo flags the sentence whose whole job is
  // denying completeness. This failed on the first real end-to-end run.
  invariantTrue(
    "the mandatory caveat is not itself read as a completeness claim",
    !claimsCompleteness(MANDATORY_CAVEAT),
  );
  invariantTrue(
    "a full document ending in the caveat is clean",
    !claimsCompleteness(`The authority states X.\n\n${MANDATORY_CAVEAT}`),
  );
  invariantTrue(
    "a real completeness claim is still caught alongside the caveat",
    claimsCompleteness(`The research is complete.\n\n${MANDATORY_CAVEAT}`),
  );
  invariantTrue(
    "'no further research is needed' is caught",
    claimsCompleteness(`No further research is needed here.\n\n${MANDATORY_CAVEAT}`),
  );
  invariantTrue(
    "'the analysis is sufficient' is caught",
    claimsCompleteness("On these facts the analysis is sufficient."),
  );
  invariantTrue(
    "ordinary analysis prose is not flagged",
    !claimsCompleteness("The record is incomplete and further authority should be sought."),
  );

  group("placement predicate");
  invariantTrue(
    "text with content after the caveat is rejected",
    !endsWithMandatoryCaveat(`${MANDATORY_CAVEAT}\n\nP.S. one more thing`),
  );
  invariantTrue(
    "trailing whitespace after the caveat is tolerated",
    endsWithMandatoryCaveat(`analysis\n\n${MANDATORY_CAVEAT}\n\n  `),
  );
}
