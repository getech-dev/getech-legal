// The memo as a real Word document.
//
// This exists because the clipboard cannot do the one thing a legal memo needs:
// actual footnote FIELDS — auto-numbered, sitting at the foot of the page,
// renumbering themselves when the author edits. Pasted HTML can only ever
// produce superscripts and a list at the end. So the download path is a
// genuinely different artefact from the copy path, not a convenience wrapper.
//
// `docx` is imported dynamically: it is a few hundred kilobytes and only needed
// by the person who clicks download, so it stays out of the page bundle.

import type { PreparedMemo, CiteSegment } from "./citation";
import { MANDATORY_CAVEAT, TRUST_LINE } from "./citation";

/**
 * Georgia, to match what the Copy button already produces — a firm whose house
 * style is Times New Roman can restyle in one click, and having paste and
 * download disagree would be worse than either choice.
 */
const SERIF = "Georgia";

// docx measures type in half-points.
const PT = (points: number) => points * 2;

export async function buildMemoDocx(
  memo: PreparedMemo,
  opts: { title: string; meta: string; attributions?: string[] },
): Promise<Blob> {
  const { Document, Packer, Paragraph, TextRun, FootnoteReferenceRun } = await import("docx");

  const runsFor = (segments: CiteSegment[]) =>
    segments.map((seg) => new TextRun({ text: seg.t, italics: seg.i === true, font: SERIF, size: PT(10) }));

  // Real footnotes, keyed by the number the reference run points at.
  const footnotes: Record<number, { children: InstanceType<typeof Paragraph>[] }> = {};
  for (const note of memo.footnotes) {
    const children: InstanceType<typeof TextRun>[] = [];
    note.items.forEach((item, i) => {
      if (i > 0) children.push(new TextRun({ text: "; ", font: SERIF, size: PT(10) }));
      children.push(...runsFor(item.segments));
    });
    children.push(new TextRun({ text: ".", font: SERIF, size: PT(10) }));
    footnotes[note.n] = { children: [new Paragraph({ children })] };
  }

  const body: InstanceType<typeof Paragraph>[] = [
    new Paragraph({
      spacing: { after: 80 },
      children: [new TextRun({ text: opts.title, bold: true, font: SERIF, size: PT(13) })],
    }),
    new Paragraph({
      spacing: { after: 280 },
      children: [new TextRun({ text: opts.meta, font: SERIF, size: PT(9), color: "666666" })],
    }),
  ];

  for (const paragraph of memo.paragraphs) {
    const children: Array<InstanceType<typeof TextRun> | InstanceType<typeof FootnoteReferenceRun>> = [];
    paragraph.forEach((proposition, i) => {
      if (i > 0) children.push(new TextRun({ text: " ", font: SERIF, size: PT(11) }));
      children.push(new TextRun({ text: proposition.text, font: SERIF, size: PT(11) }));
      // A proposition whose sources were all unknown carries no note.
      if (proposition.n > 0) children.push(new FootnoteReferenceRun(proposition.n));
    });
    body.push(new Paragraph({ spacing: { after: 200, line: 320 }, children }));
  }

  body.push(
    new Paragraph({
      spacing: { before: 320 },
      children: [new TextRun({ text: TRUST_LINE, font: SERIF, size: PT(8.5), color: "666666" })],
    }),
  );

  // Required licence notices, on the document itself. This is the artefact that
  // gets mailed to a client, so an acknowledgement the licence requires has to
  // survive the download — not just sit on a screen nobody kept.
  for (const notice of opts.attributions ?? []) {
    if (!notice) continue;
    body.push(
      new Paragraph({
        spacing: { before: 40 },
        children: [new TextRun({ text: notice, font: SERIF, size: PT(8.5), color: "666666" })],
      }),
    );
  }

  // The caveat is mandatory and must be the final substantive text of every
  // export. The screen and HTML/clipboard document already follow this rule;
  // a Word download must not silently become the exception.
  body.push(
    new Paragraph({
      spacing: { before: 140 },
      children: [new TextRun({ text: MANDATORY_CAVEAT, font: SERIF, size: PT(9), color: "444444" })],
    }),
  );

  const doc = new Document({
    creator: "Getech legal engine",
    title: opts.title,
    description: opts.meta,
    footnotes,
    sections: [{ children: body }],
  });

  return Packer.toBlob(doc);
}

/** A filename a lawyer can find again: the question, dated, slugged. */
export function memoFilename(title: string, startedAt: string): string {
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  const date = /^(\d{4}-\d{2}-\d{2})/.exec(startedAt)?.[1] ?? "memo";
  return `${slug || "research-memo"}-${date}.docx`;
}
