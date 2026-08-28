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

/**
 * Words a title keeps lowercase unless they open or close it. Without this a
 * memo title reads "Texas Premises Liability Standard For A Supermarket
 * Customer", which no firm would send out.
 */
const TITLE_MINOR_WORDS = new Set([
  "a", "an", "and", "as", "at", "but", "by", "for", "in", "nor", "of", "on",
  "or", "per", "the", "to", "v", "v.", "via", "vs", "vs.", "with",
]);

/**
 * Title case that leaves existing capitalisation alone.
 *
 * A word already carrying capitals is a citation, a party name or an acronym —
 * "CREAC", "H-E-B", "McDonald" — and lowercasing it to re-capitalise the first
 * letter would corrupt it. Only all-lowercase words are touched.
 */
export function titleCase(raw: string): string {
  const trimmed = raw.trim().replace(/[.\s]+$/, "");
  if (!trimmed) return trimmed;
  const words = trimmed.split(/(\s+)/);
  let index = 0;
  return words
    .map((token) => {
      if (/^\s+$/.test(token)) return token;
      const position = index++;
      const isEdge = position === 0 || index === Math.ceil(words.length / 2);
      if (token !== token.toLowerCase()) return token;
      if (!isEdge && TITLE_MINOR_WORDS.has(token)) return token;
      return token.charAt(0).toUpperCase() + token.slice(1);
    })
    .join("");
}

export async function buildMemoDocx(
  memo: PreparedMemo,
  opts: {
    title: string;
    meta: string;
    attributions?: string[];
    /** Caption fields. Omitted lines are simply not printed. */
    caption?: { preparedFor?: string; preparedBy?: string; date?: string };
  },
): Promise<Blob> {
  const { Document, Packer, Paragraph, TextRun, FootnoteReferenceRun, HeadingLevel } = await import("docx");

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

  // The caption an office memorandum opens with. Only lines we actually know
  // are printed: inventing a "TO:" for a memo nobody assigned would be worse
  // than leaving it out, and a lawyer can add it in Word in two seconds.
  const captionLine = (label: string, value: string) =>
    new Paragraph({
      spacing: { after: 20 },
      children: [
        new TextRun({ text: `${label}:	`, font: SERIF, size: PT(9.5), bold: true, color: "444444" }),
        new TextRun({ text: value, font: SERIF, size: PT(9.5), color: "444444" }),
      ],
    });

  const body: InstanceType<typeof Paragraph>[] = [
    new Paragraph({
      spacing: { after: 120 },
      children: [new TextRun({ text: "MEMORANDUM", font: SERIF, size: PT(9), bold: true, color: "666666" })],
    }),
  ];
  if (opts.caption?.preparedFor) body.push(captionLine("TO", opts.caption.preparedFor));
  if (opts.caption?.preparedBy) body.push(captionLine("FROM", opts.caption.preparedBy));
  if (opts.caption?.date) body.push(captionLine("DATE", opts.caption.date));
  body.push(captionLine("RE", titleCase(opts.title)));
  body.push(
    new Paragraph({ spacing: { after: 200 }, children: [new TextRun({ text: "" })] }),
    // A real Title style, not bold text pretending to be one: Word's navigation
    // pane, a generated table of contents and a firm restyling to its own house
    // font all key off named styles, and direct formatting is invisible to them.
    new Paragraph({
      heading: HeadingLevel.TITLE,
      spacing: { after: 80 },
      children: [new TextRun({ text: titleCase(opts.title) })],
    }),
    new Paragraph({
      spacing: { after: 280 },
      children: [new TextRun({ text: opts.meta, font: SERIF, size: PT(9), color: "666666" })],
    }),
  );

  const citedParagraph = (paragraph: (typeof memo.paragraphs)[number]) => {
    const children: Array<InstanceType<typeof TextRun> | InstanceType<typeof FootnoteReferenceRun>> = [];
    paragraph.forEach((proposition, i) => {
      if (i > 0) children.push(new TextRun({ text: " ", font: SERIF, size: PT(11) }));
      children.push(new TextRun({ text: proposition.text, font: SERIF, size: PT(11) }));
      // A proposition whose sources were all unknown carries no note.
      if (proposition.n > 0) children.push(new FootnoteReferenceRun(proposition.n));
    });
    return new Paragraph({ spacing: { after: 200, line: 320 }, children });
  };

  // Office-memo convention puts each section title in caps at the head of its
  // section. Heading 1 is a real named style, so the navigation pane and any
  // generated table of contents pick these up.
  const sectionHeading = (text: string) =>
    new Paragraph({
      heading: HeadingLevel.HEADING_1,
      children: [new TextRun({ text: text.toUpperCase() })],
    });

  if (memo.sections.length > 0) {
    for (const section of memo.sections) {
      body.push(sectionHeading(section.heading));
      for (const line of section.lines) {
        body.push(new Paragraph({
          spacing: { after: 140, line: 320 },
          children: [new TextRun({ text: line, font: SERIF, size: PT(11) })],
        }));
      }
      for (const index of section.paragraphIndices) {
        const paragraph = memo.paragraphs[index];
        if (paragraph) body.push(citedParagraph(paragraph));
      }
    }
  } else {
    // No context supplied: render exactly as before, one flowing Discussion.
    for (const paragraph of memo.paragraphs) body.push(citedParagraph(paragraph));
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
    title: titleCase(opts.title),
    description: opts.meta,
    footnotes,
    styles: {
      // Named styles carry the house look. Changing SERIF here restyles the
      // whole document, which is what the header comment promises and what
      // direct formatting alone could never deliver.
      default: {
        document: { run: { font: SERIF, size: PT(11) }, paragraph: { spacing: { line: 320 } } },
        title: {
          run: { font: SERIF, size: PT(16), bold: true, color: "1A1A1A" },
          paragraph: { spacing: { after: 80 } },
        },
        heading1: {
          run: { font: SERIF, size: PT(12), bold: true, color: "1A1A1A" },
          paragraph: { spacing: { before: 280, after: 120 } },
        },
        footnoteText: { run: { font: SERIF, size: PT(9) } },
      },
    },
    sections: [{ children: body }],
  });

  return Packer.toBlob(doc);
}

/** A filename a lawyer can find again: the question, dated, slugged. */
export function memoFilename(title: string, startedAt: string): string {
  const slug = titleCase(title)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  const date = /^(\d{4}-\d{2}-\d{2})/.exec(startedAt)?.[1] ?? "memo";
  return `${slug || "research-memo"}-${date}.docx`;
}
