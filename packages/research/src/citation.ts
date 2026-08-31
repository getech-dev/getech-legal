// Citation formatting and footnote assembly — deterministic, in code.
//
// The model tells us which sources back a proposition. It never writes a
// citation string. Everything below is derived from LegalSource fields that
// came out of an official repository, so a footnote cannot be fabricated.
//
// Conventions applied (standard US legal practice):
//  · one footnote marker per PROPOSITION, not per source; the note carries
//    every supporting authority, semicolon-separated
//  · numbering is sequential by order of appearance
//  · an authority already cited in an earlier note takes a `supra note n`
//    short form rather than repeating the full citation
//  · reported cases (those carrying a reporter citation) take the YEAR only;
//    unreported ones keep the full date

import type { LegalSource, Memo, MemoProposition } from "./types";
import { stateStatuteCitation } from "./us-state-citation";
import { citedCourt } from "./court-citation";

/** A run of text; `i` marks italics (case names, `supra`). */
export type CiteSegment = { t: string; i?: boolean };

export type FootnoteItem = {
  sourceId: string;
  /** Present only when the source is in the evidence set. */
  segments: CiteSegment[];
};

export type Footnote = {
  n: number;
  items: FootnoteItem[];
};

/** A proposition with its assigned footnote number. */
export type NumberedProposition = MemoProposition & { n: number };

/**
 * The standard office-memorandum sections.
 *
 * A law office memo carries a fixed skeleton — caption, Question Presented,
 * Brief Answer, Statement of Facts, Discussion, Conclusion — and CREAC is the
 * reasoning order INSIDE the Discussion, not a set of headings of its own. The
 * memo previously rendered as a title and an undivided wall of prose, which is
 * the Discussion section alone.
 *
 * Every section here is assembled from data the run already produced and
 * verified. Nothing is generated to fill a heading: the questions are the
 * confirmed issues verbatim, the facts are the plan's supplied facts and stated
 * assumptions, and the Brief Answer is an existing verified paragraph, never a
 * fresh conclusion written outside the verification gate.
 */
export type MemoSectionKind =
  | "question-presented"
  | "brief-answer"
  | "statement-of-facts"
  | "discussion"
  | "conclusion"
  | "research-limits";

export type MemoSection = {
  kind: MemoSectionKind;
  /** Rendered in caps, as office-memo convention requires. */
  heading: string;
  /** Plain prose carrying no citations — questions, facts, assumptions. */
  lines: string[];
  /** Indices into PreparedMemo.paragraphs, for cited prose. */
  paragraphIndices: number[];
};

/** What the run already knows, mapped onto the memo's standard sections. */
export type MemoContext = {
  outputStructure?: "irac" | "ilac" | "creac";
  issues?: readonly { question: string; material?: boolean }[];
  suppliedFacts?: readonly { text: string; material?: boolean }[];
  assumptions?: readonly { text: string; material?: boolean }[];
};

export type PreparedMemo = {
  title: string;
  paragraphs: NumberedProposition[][];
  footnotes: Footnote[];
  /** Empty when no context was supplied — the memo then renders as before. */
  sections: MemoSection[];
};

const MONTHS = [
  "Jan.", "Feb.", "Mar.", "Apr.", "May", "June",
  "July", "Aug.", "Sept.", "Oct.", "Nov.", "Dec.",
];

/** ISO or loose date string → "Oct. 15, 2001". Falls back to whatever it got. */
export function fullDate(raw: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(raw.trim());
  if (!m) return raw.trim();
  const month = MONTHS[Number(m[2]) - 1];
  if (!month) return m[1];
  return `${month} ${Number(m[3])}, ${m[1]}`;
}

export function year(raw: string): string {
  const m = /(\d{4})/.exec(raw);
  return m ? m[1] : raw.trim();
}

/**
 * Short form for a repeat citation: the party name before "v.", or the text
 * up to the first comma. Deliberately conservative — these titles come from
 * the repositories and we would rather under-shorten than mangle one.
 */
/**
 * Parties that identify nothing on a short reference. "R v Jordan" shortens to
 * "Jordan", not to "R" — the Crown is a party to every criminal appeal, and
 * "United States" to a great many federal ones.
 */
const GENERIC_PARTY =
  /^(?:R|Rex|Regina|The\s+(?:King|Queen|Crown)|United\s+States(?:\s+of\s+America)?|People|State|Commonwealth|HM\s+Advocate|HMA)$/i;

export function shortName(title: string): string {
  const parts = title.split(/\s+v\.?\s+/i);
  if (parts.length > 1) {
    const first = parts[0].trim();
    // "R (on the application of X)" is the Crown too, on X's behalf.
    const crownOnBehalf = /^R\s*\(/i.test(first);
    const chosen = GENERIC_PARTY.test(first) || crownOnBehalf ? parts[1] : first;
    return chosen.split(",")[0].trim();
  }
  return title.split(",")[0].trim();
}

/**
 * A repository package reference ("USCODE-2024-title11-chap13-subchapI-sec1302")
 * is an identifier, not a citation. Providers should never hand one over, but a
 * document is the wrong place to discover that they did — fall back to the
 * section heading instead of printing an identifier at a client.
 */
function isPackageReference(value: string): boolean {
  return /^[A-Z]{3,}-\d{4}-/.test(value.trim());
}

function statuteCite(s: LegalSource): string {
  const citation = (s.citation ?? "").trim();
  if (!citation || isPackageReference(citation)) return s.title.trim();
  // The corpus's own label is a retrieval key, not a citation. Translating it
  // is the difference between "N.Y. RPP Law § 235-B" and the warranty of
  // habitability as anyone actually cites it.
  return s.provider === "openuslaw" ? stateStatuteCitation(s, citation) : citation;
}

/** Case names shorten to the first party; instruments to their designation. */
function shortCaseName(s: LegalSource): string {
  const citation = (s.citation ?? "").trim();
  // A CJEU judgment is identified by its case number, not by the institution
  // that happened to bring it — "Case C-311/18" beats "Data Protection
  // Commissioner", which is the applicant in a great many of them.
  if (ECLI.test(citation) && !ECLI_STRASBOURG.test(citation)) {
    const caseNumber = CJEU_CASE_NUMBER.exec(s.title)?.[1];
    if (caseNumber) return caseNumber;
  }
  return shortName(s.title);
}

// A UK neutral citation encodes the court AND the year: [2023] EWCA Civ 926 is
// the Court of Appeal, Civil Division, 2023. Appending "(Court of Appeal 2023)"
// after it is not just redundant, it is wrong — and OSCOLA takes no comma
// before it either.
const UK_NEUTRAL =
  /\[\d{4}\]\s+(?:EWCA|EWHC|UKSC|UKPC|UKHL|EWFC|EWCOP|EWCC|UKUT|UKFTT|UKIPTRIB)\b/i;

/** European Case Law Identifiers likewise carry court and year inside them. */
const ECLI = /^ECLI:/i;
const ECLI_STRASBOURG = /^ECLI:CE:ECHR:/i;

/**
 * Canadian neutral citations — "2016 SCC 27" — also encode year and court.
 * McGill style DOES take a comma before them, unlike OSCOLA, so this is a
 * separate branch rather than a shared "neutral citation" one.
 */
const CA_NEUTRAL =
  /^\d{4}\s+(?:SCC|FCA|FC|TCC|CMAC|ONCA|ONSC|ONCJ|BCCA|BCSC|BCPC|ABCA|ABQB|ABKB|SKCA|SKQB|SKKB|MBCA|MBQB|MBKB|NSCA|NSSC|NBCA|NBQB|PECA|NLCA|NLSC|YKCA|NWTCA|NUCA|QCCA|QCCS|QCCQ)\s+\d{1,5}$/i;

/** CJEU judgments are cited case-number first: "Case C-311/18 Name ECLI:…". */
const CJEU_CASE_NUMBER = /\(?\b(Cases?\s+[CTF]-\d+\/\d+(?:\s*(?:to|and|&)\s*[CTF]?-?\d+\/\d+)*)\)?/i;

/**
 * EU instruments are published under a long title that runs to hundreds of
 * characters. The citable designation is the short form inside it —
 * "Regulation (EU) 2016/679" — plus whatever provision was pinpointed.
 */
const EU_INSTRUMENT =
  /\b((?:Regulation|Directive|Decision|Recommendation)\s*(?:\((?:EU|EC|EEC|Euratom)\)\s*)?(?:No\s*)?\d{1,4}\/\d{2,4}(?:\/(?:EU|EC|EEC|Euratom))?)/i;
const PINPOINT = /,\s*((?:art|reg|s|sch|para|rule|r)\.?\s*[\dA-Za-z().]+)\s*$/i;

function shortInstrument(citation: string): string {
  const instrument = EU_INSTRUMENT.exec(citation)?.[1];
  if (!instrument) return citation;
  const pinpoint = PINPOINT.exec(citation)?.[1];
  return pinpoint ? `${instrument}, ${pinpoint}` : instrument;
}

/** Full citation for a source, as segments so case names can be italicised. */
export function fullCite(s: LegalSource): CiteSegment[] {
  if (s.type !== "case") {
    // Statutes and regulations cite by their own designation.
    return [{ t: shortInstrument(statuteCite(s)) }];
  }

  const citation = (s.citation ?? "").trim();
  const title = s.title.trim();

  // ---- UK: name, space, neutral citation. Nothing after it.
  if (UK_NEUTRAL.test(citation)) {
    return [{ t: title, i: true }, { t: ` ${citation}` }];
  }

  // ---- Strasbourg: the ECLI already says court and date.
  if (ECLI_STRASBOURG.test(citation)) {
    return [{ t: title, i: true }, { t: ` ${citation}` }];
  }

  // ---- Canada: comma, neutral citation, and nothing after it.
  if (CA_NEUTRAL.test(citation)) {
    return [{ t: title, i: true }, { t: `, ${citation}` }];
  }

  // ---- CJEU: case number leads, then the name, then the ECLI.
  if (ECLI.test(citation)) {
    const caseNumber = CJEU_CASE_NUMBER.exec(title)?.[1];
    const bare = caseNumber
      ? title.replace(CJEU_CASE_NUMBER, "").replace(/\s*\(\s*\)\s*/g, " ").replace(/\s{2,}/g, " ").replace(/[\s,]+$/, "").trim()
      : title;
    const segments: CiteSegment[] = [];
    if (caseNumber) segments.push({ t: `${caseNumber} ` });
    segments.push({ t: bare, i: true }, { t: ` ${citation}` });
    return segments;
  }

  // ---- US and anything else: Bluebook.
  const segments: CiteSegment[] = [{ t: title, i: true }];
  if (citation) segments.push({ t: `, ${citation}` });

  // Reported → year only. Unreported → full date, which is what identifies it.
  const when = s.date ? (citation ? year(s.date) : fullDate(s.date)) : "";
  // The court as a citation names it. The repository's display label — "Texas
  // Court of Appeals, 12th District (Tyler)" — belongs in a search result, not
  // inside a parenthetical.
  const inner = [citedCourt(s.providerCourtId, s.court), when].filter(Boolean).join(" ");
  if (inner) segments.push({ t: ` (${inner})` });
  return segments;
}

/**
 * Short form for a statute or regulation: the section designation alone.
 * "11 U.S.C. § 365(d)(4)" → "§ 365(d)(4)". A short form that repeats the whole
 * citation is not a short form.
 */
function shortSection(citation: string): string {
  const m = /(§+\s*\S+)/.exec(citation);
  return m ? m[1].replace(/\s+/g, " ").trim() : citation;
}

/**
 * Short form for a statute or regulation on a repeat reference.
 *
 * US practice shortens to the section: "§ 365(d)(4), supra note 2". Canadian
 * and UK practice shortens to the Act's short title instead — "Bankruptcy and
 * Insolvency Act, supra note 3" — because "s 65.2" alone identifies nothing
 * once several statutes are in play. The section symbol is the tell.
 */
function shortStatute(citation: string): string {
  if (citation.includes("§")) return shortSection(citation);
  const shortTitle = citation.split(",")[0].trim();
  return shortTitle || citation;
}

/**
 * A repeat reference, in the short form its own citation system uses.
 *
 * `supra` IS NOT UNIVERSAL, and this used to apply it to everything.
 *
 * Bluebook Rule 4.2 states that supra and hereinafter "should not be used to
 * refer to cases; statutes; constitutions; legislative materials …; restatements;
 * model codes; or regulations", save in extraordinary circumstances such as an
 * unusually long name. Those are precisely the authority types this engine
 * retrieves, so for US material every repeat reference the memo produced was
 * wrong — a thing a reviewing lawyer notices immediately. The correct US short
 * form is the case's short name, or the statute's section, standing alone.
 *
 * Other systems differ, and the fix is not to purge supra but to apply each
 * system's own rule:
 *   · McGill (Canada) DOES take "supra note n" for cases and statutes.
 *   · OSCOLA (UK) cross-references as "(n 5)" rather than with supra, and a
 *     neutral citation is already short, so the citation itself is the short form.
 *   · EU instruments are identified by designation, which is self-shortening.
 *
 * Jurisdiction is read off the source rather than guessed from the citation's
 * shape, because the shape is what led to a single rule being applied to all four.
 */
export function supraCite(s: LegalSource, note: number): CiteSegment[] {
  const short = s.type === "case" ? shortCaseName(s) : shortStatute(shortInstrument(statuteCite(s)));
  // A case number is a label, not a party name — it is not italicised.
  const italic = s.type === "case" && !/^Cases?\s+[CTF]-/i.test(short);

  switch (s.jurisdiction) {
    case "ca":
      // McGill permits supra for cases and legislation alike.
      return [{ t: short, i: italic }, { t: ", " }, { t: "supra", i: true }, { t: ` note ${note}` }];

    case "uk":
      // OSCOLA: a bracketed back-reference, no supra, no comma before it.
      return [{ t: short, i: italic }, { t: ` (n ${note})` }];

    case "eu":
      // The designation or case number already identifies it; a pointer to the
      // earlier note is a courtesy rather than a citation element.
      return [{ t: short, i: italic }, { t: ` (n ${note})` }];

    case "us":
    default:
      // Bluebook 4.2: the short form alone. No supra for cases, statutes or
      // regulations. Dropping the back-pointer is the point, not an omission.
      return [{ t: short, i: italic }];
  }
}

/**
 * Assign footnote numbers and build the notes.
 * Sources not present in the evidence map are skipped — the verifier should
 * already have removed such propositions, this is the belt to its braces.
 */
/**
 * The standard sections, built only from what the run already established.
 *
 * BRIEF ANSWER IS NOT WRITTEN HERE. CREAC leads with the conclusion, so when
 * that structure was requested the first paragraph already IS the answer — it
 * has been through synthesis and verification like every other paragraph. It is
 * pointed at, not composed, and it is then excluded from the Discussion so the
 * reader does not meet it twice. Under IRAC the conclusion comes last rather
 * than first, so no Brief Answer is claimed at all.
 */
function memoSections(
  paragraphs: readonly NumberedProposition[][],
  context: MemoContext | undefined,
): MemoSection[] {
  if (!context || paragraphs.length === 0) return [];
  const sections: MemoSection[] = [];

  // Sections used to be assigned from a paragraph COUNT, which cannot tell
  // analysis from a research limitation. `appendCoverageDisclosures` appends
  // its limitations last, so under IRAC and ILAC — where the last paragraph is
  // the Conclusion — the memo's conclusion was literally "Research budget
  // limitation in this run: ...". Under CREAC it landed inside the Discussion,
  // read as analysis. And a status-only memo, whose single paragraph is a
  // limitation, was headed BRIEF ANSWER.
  //
  // A limitation is not analysis and is never a conclusion. Only substantive
  // paragraphs are eligible to be one.
  const isLimitation = (paragraph: readonly NumberedProposition[]) =>
    paragraph.length > 0 && paragraph.every((proposition) => proposition.propositionKind === "uncertainty");
  const substantive = paragraphs.map((_, index) => index).filter((index) => !isLimitation(paragraphs[index]));
  const limitations = paragraphs.map((_, index) => index).filter((index) => isLimitation(paragraphs[index]));

  const questions = (context.issues ?? [])
    .filter((issue) => issue.material !== false)
    .map((issue) => issue.question.trim())
    .filter(Boolean);
  if (questions.length > 0) {
    sections.push({ kind: "question-presented", heading: "Question Presented", lines: questions, paragraphIndices: [] });
  }

  // Where the conclusion sits depends entirely on the organisation the lawyer
  // asked for. CREAC opens with it, so the first paragraph IS the Brief Answer.
  // IRAC and ILAC close with it, so the last paragraph is the Conclusion and
  // there is no Brief Answer to claim without composing one — which this never
  // does. Both point at a paragraph that has already been verified.
  const leadsWithConclusion = context.outputStructure === "creac" && substantive.length > 1;
  const endsWithConclusion =
    (context.outputStructure === "irac" || context.outputStructure === "ilac") && substantive.length > 1;
  if (leadsWithConclusion) {
    sections.push({ kind: "brief-answer", heading: "Brief Answer", lines: [], paragraphIndices: [substantive[0]] });
  }

  const facts = (context.suppliedFacts ?? []).map((fact) => fact.text.trim()).filter(Boolean);
  // Assumptions are marked as such. A reader must never mistake something the
  // system assumed for something the lawyer supplied.
  const assumed = (context.assumptions ?? [])
    .map((fact) => fact.text.trim())
    .filter(Boolean)
    .map((text) => `Assumed: ${text}`);
  if (facts.length > 0 || assumed.length > 0) {
    sections.push({ kind: "statement-of-facts", heading: "Statement of Facts", lines: [...facts, ...assumed], paragraphIndices: [] });
  }

  const discussion = substantive.slice(
    leadsWithConclusion ? 1 : 0,
    endsWithConclusion ? substantive.length - 1 : substantive.length,
  );
  if (discussion.length > 0) {
    sections.push({ kind: "discussion", heading: "Discussion", lines: [], paragraphIndices: discussion });
  }
  if (endsWithConclusion) {
    sections.push({ kind: "conclusion", heading: "Conclusion", lines: [], paragraphIndices: [substantive[substantive.length - 1]] });
  }
  // Last, under its own heading, so what the run could not establish is never
  // mistaken for what it did.
  if (limitations.length > 0) {
    sections.push({ kind: "research-limits", heading: "Research Limits", lines: [], paragraphIndices: limitations });
  }
  return sections;
}

export function prepareMemo(memo: Memo, sources: LegalSource[], context?: MemoContext): PreparedMemo {
  const byId = new Map(sources.map((s) => [s.id, s]));
  const firstNote = new Map<string, number>();
  const footnotes: Footnote[] = [];
  let n = 0;

  const paragraphs = memo.paragraphs.map((para) =>
    para.map((prop) => {
      const items: FootnoteItem[] = [];
      for (const id of prop.sourceIds) {
        const source = byId.get(id);
        if (!source) continue;
        const seen = firstNote.get(id);
        items.push({
          sourceId: id,
          segments: seen === undefined ? fullCite(source) : supraCite(source, seen),
        });
      }
      if (items.length === 0) return { ...prop, n: 0 };

      n += 1;
      for (const item of items) {
        if (!firstNote.has(item.sourceId)) firstNote.set(item.sourceId, n);
      }
      footnotes.push({ n, items });
      return { ...prop, n };
    }),
  );

  return {
    title: memo.title,
    paragraphs,
    footnotes,
    sections: memoSections(paragraphs, context),
  };
}

/** Segments → plain text. */
export function segmentsToText(segments: CiteSegment[]): string {
  return segments.map((s) => s.t).join("");
}

/** Segments → HTML, for the clipboard and for .docx generation later. */
export function segmentsToHtml(segments: CiteSegment[]): string {
  return segments
    .map((s) => {
      const escaped = s.t
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;");
      return s.i ? `<i>${escaped}</i>` : escaped;
    })
    .join("");
}

/** One footnote rendered end to end: "authority; authority; authority." */
export function footnoteToHtml(note: Footnote): string {
  return `${note.items.map((i) => segmentsToHtml(i.segments)).join("; ")}.`;
}

export function footnoteToText(note: Footnote): string {
  return `${note.items.map((i) => segmentsToText(i.segments)).join("; ")}.`;
}

const SERIF = "font-family:Georgia,'Times New Roman',serif";

export const TRUST_LINE =
  "Research support for lawyer review — not legal advice. Verify before reliance.";

// Re-exported so document consumers get the caveat from the same module that
// builds the document, and cannot end up with the text and the placement rule
// coming from different versions.
export { MANDATORY_CAVEAT } from "./caveat";
import { MANDATORY_CAVEAT as CAVEAT } from "./caveat";

/**
 * The memo as a document, in both clipboard flavours.
 *
 * HTML is what Word reads: serif throughout, real <sup> markers, and notes on a
 * hanging indent. Plain text is set explicitly rather than derived, so a plain
 * editor keeps its [n] markers instead of flattening a superscript into the
 * word before it ("time-limited.1").
 *
 * NOTE: clipboard HTML cannot produce true Word footnote FIELDS — the
 * auto-numbered, bottom-of-page kind. What pastes is an endnote block. Real
 * footnote fields require .docx generation.
 */
export function memoToDocument(
  memo: PreparedMemo,
  opts: { title: string; meta: string; attributions?: string[] },
): { html: string; text: string } {
  // Licence notices travel with the document, not with the screen. A memo
  // pasted into Word and mailed to a client is the copy that leaves the firm,
  // and the licences that require acknowledgement require it there most of all.
  const notices = (opts.attributions ?? []).filter(Boolean);
  const body = memo.paragraphs
    .map(
      (para) =>
        `<p style="${SERIF};font-size:11pt;line-height:1.5;margin:0 0 10pt">${para
          .map((p) => `${escapeHtml(p.text)}${p.n > 0 ? `<sup>${p.n}</sup>` : ""}`)
          .join(" ")}</p>`,
    )
    .join("");

  const notes = memo.footnotes
    .map(
      (n) =>
        `<p style="${SERIF};font-size:9.5pt;line-height:1.35;margin:0 0 4pt;` +
        `text-indent:-18pt;padding-left:18pt"><sup>${n.n}</sup>&nbsp;${footnoteToHtml(n)}</p>`,
    )
    .join("");

  const html =
    `<div style="${SERIF}">` +
    `<p style="${SERIF};font-size:13pt;font-weight:bold;margin:0 0 4pt">${escapeHtml(opts.title)}</p>` +
    `<p style="${SERIF};font-size:9pt;color:#666;margin:0 0 14pt">${escapeHtml(opts.meta)}</p>` +
    body +
    `<hr style="width:30%;margin:14pt 0 8pt;border:0;border-top:1px solid #999">` +
    notes +
    `<p style="${SERIF};font-size:8.5pt;color:#666;margin:12pt 0 0">${TRUST_LINE}</p>` +
    notices
      .map(
        (n) =>
          `<p style="${SERIF};font-size:8.5pt;color:#666;margin:2pt 0 0">${escapeHtml(n)}</p>`,
      )
      .join("") +
    // The mandatory caveat is the LAST text of every export. Nothing — not a
    // notice, not a signature line — may follow it.
    `<p style="${SERIF};font-size:9pt;color:#444;margin:12pt 0 0">${escapeHtml(CAVEAT)}</p>` +
    `</div>`;

  const text =
    `${opts.title}\n${opts.meta}\n\n` +
    memo.paragraphs
      .map((para) => para.map((p) => `${p.text}${p.n > 0 ? `[${p.n}]` : ""}`).join(" "))
      .join("\n\n") +
    `\n\n${"-".repeat(24)}\n` +
    memo.footnotes.map((n) => `${n.n}. ${footnoteToText(n)}`).join("\n") +
    `\n\n${TRUST_LINE}` +
    (notices.length > 0 ? `\n${notices.join("\n")}` : "") +
    `\n\n${CAVEAT}`;

  return { html, text };
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
