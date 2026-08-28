// Proves the client-facing Word document, without a browser.
//
// The memo download is built in the browser, so the only way it had ever been
// checked was to click Download and open the file — and the in-app browser
// sandboxes downloads, which left the document itself unverified while the
// screen path was verified. This builds the same document in Node and prints
// its structure, so a change to sections, styles or the caption is visible in
// one command:
//
//   node_modules/.bin/tsx scripts/check-memo-document.mts [creac|irac|ilac]
//   python scripts/show-docx.py .memo-check.docx
//
// Expect: a MEMORANDUM caption, the Title style, and Heading1 on each of
// QUESTION PRESENTED, BRIEF ANSWER, STATEMENT OF FACTS and DISCUSSION.

import { writeFileSync } from "node:fs";
import { prepareMemo } from "../packages/research/src/citation";
import { buildMemoDocx } from "../packages/research/src/docx";

const memo = {
  title: "Texas Premises-Liability Notice for Water Near a Refrigerated Display",
  paragraphs: [
    [{ text: "On the retained authority, the claim turns on notice.", sourceIds: ["s1"], issueId: "i1", propositionKind: "application" as const }],
    [{ text: "A possessor owes an invitee reasonable care.", sourceIds: ["s1"], issueId: "i1", propositionKind: "governing-rule" as const }],
    [{ text: "Constructive notice requires temporal evidence.", sourceIds: ["s1"], issueId: "i2", propositionKind: "element" as const }],
  ],
};
const sources = [{
  id: "s1", provider: "courtlistener", jurisdiction: "us", type: "case",
  title: "Keetch v. Kroger Co.", citation: "845 S.W.2d 262", court: "Tex.",
  date: "1992-12-02", url: "https://example.test", excerpt: "x", meta: [],
  textCompleteness: "full",
} as never];

const structure = (process.argv[2] as "creac" | "irac" | "ilac") ?? "creac";
console.log("organisation:", structure);
const prepared = prepareMemo(memo as never, sources as never, {
  outputStructure: structure,
  issues: [{ question: "Whether the store had constructive notice of the water." }],
  suppliedFacts: [{ text: "The customer slipped on water near a refrigerated display." }],
  assumptions: [{ text: "The store controlled the area." }],
});
console.log("sections:", prepared.sections.map((s) => s.heading).join(" | "));

async function main() {

const blob = await buildMemoDocx(prepared, {
  title: memo.title,
  meta: `${structure.toUpperCase()} continuous prose · Prepared August 28, 2026 · US sources`,
  caption: { preparedBy: "Ife Obijiofor, Pilot owner", date: "August 28, 2026" },
});
  const bytes = Buffer.from(await blob.arrayBuffer());
  writeFileSync("./.memo-check.docx", bytes);
  console.log(`written .memo-check.docx (${bytes.length} bytes)`);
  console.log("inspect with: python scripts/show-docx.py .memo-check.docx");
}
void main();
