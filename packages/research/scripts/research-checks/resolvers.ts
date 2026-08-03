// Live-repository checks: the citation resolvers, against the real archives.
//
// These are `observed` rather than `invariant` — they need seven government APIs
// to be up, and an offline laptop must not look like a broken build. They are
// still the most valuable checks in the suite, because a resolver that silently
// starts answering "false" turns real authority into reported fabrication, and
// nothing else in the system would notice.
//
// Every case is a matched pair: one authority that exists and one that does not.
// A resolver stuck on "true" and a resolver stuck on "false" are both broken, and
// only a pair catches both.

import { verifyFindings } from "../../src/verify";
import { resolveCfrNode } from "../../src/providers/ecfr";
import { resolveUkNeutralCitation } from "../../src/providers/findcaselaw";
import { resolveCelex } from "../../src/providers/eurlex";
import { resolveNeutralCitation } from "../../src/providers/canlii";
import { EVIDENCE, finding, usRegulationPart } from "./fixtures";
import { group, heading, note, observed } from "./harness";

export async function run(): Promise<void> {
  heading("Live resolvers — CanLII");
  group("resolver-canlii");
  observed("real SCC neutral citation resolves", await resolveNeutralCitation("2011 SCC 44"), true);
  observed("fabricated SCC citation is refuted", await resolveNeutralCitation("2099 SCC 9999"), false);
  observed("real ONCA neutral citation resolves", await resolveNeutralCitation("2018 ONCA 407"), true);
  observed("fabricated ONCA citation is refuted", await resolveNeutralCitation("2099 ONCA 9999"), false);
  observed("real BCCA neutral citation resolves", await resolveNeutralCitation("2022 BCCA 379"), true);
  observed("real FCA neutral citation resolves", await resolveNeutralCitation("2023 FCA 128"), true);
  observed("an unsupported identifier is cannot-say", await resolveNeutralCitation("3590891"), null);

  heading("Live resolvers — eCFR");
  group("resolver-ecfr");

  // The pair that mattered: a CFR PART looked up as a SECTION 404s, so before
  // this was fixed the verifier reported Regulation Z as a fabrication.
  observed("real section resolves", await resolveCfrNode("29", { kind: "section", value: "1910.1200" }), true);
  observed("fabricated section refuted", await resolveCfrNode("29", { kind: "section", value: "9999.9999" }), false);
  observed("real PART resolves", await resolveCfrNode("12", { kind: "part", value: "1026" }), true);
  observed("fabricated part refuted", await resolveCfrNode("12", { kind: "part", value: "9999" }), false);

  // End to end through the verifier: a part-level citation that IS in evidence
  // must survive, and the routing must not send it down the section path.
  const partKept = await verifyFindings(
    [finding("12 C.F.R. pt. 1026 governs the disclosure of credit terms.", [usRegulationPart.id])],
    EVIDENCE,
  );
  observed("a retrieved CFR part survives the verifier", partKept.findings.length, 1);
  if (partKept.findings.length === 0) {
    note(`dropped because: ${partKept.verification.dropped[0]?.reason}`);
  }

  heading("Live resolvers — Find Case Law");
  group("resolver-findcaselaw");
  note("Citation resolution stays live while the computational-analysis sweep is withheld:");
  note("opening one named judgment is inside the Open Justice Licence, and it is what");
  note("keeps a fabricated UK citation catchable in the meantime.");
  observed("real UK neutral citation resolves", await resolveUkNeutralCitation("[2015] UKSC 72"), true);
  observed("fabricated UK neutral citation refuted", await resolveUkNeutralCitation("[2015] UKSC 9999"), false);
  observed(
    "an unmapped court is 'cannot say', never 'fake'",
    await resolveUkNeutralCitation("[1971] Ch 552"),
    null,
  );

  heading("Live resolvers — EUR-Lex");
  group("resolver-eurlex");
  observed("real CELEX resolves (GDPR)", await resolveCelex("32016R0679"), true);
  observed("fabricated CELEX refuted", await resolveCelex("39999R9999"), false);
}
