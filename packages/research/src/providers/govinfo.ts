// govinfo: federal statute law in all three of its arrangements. Requires a
// free api.data.gov key. Docs: https://api.govinfo.gov/docs/
//
// USCODE is the Code: general and permanent law arranged by subject, and what a
// lawyer cites day to day. PLAW is the Act exactly as Congress passed it.
// STATUTE is the Statutes at Large, the permanent chronological record.
//
// These are not three bodies of law. They are one body in three arrangements,
// and the difference decides real questions: provisions that are temporary,
// local or purely amendatory never reach the Code at all, effective-date and
// savings clauses commonly live only in the Act, and for the Code titles that
// have not been enacted into positive law the Statutes at Large is the
// controlling text where the two disagree. Searching the Code alone answers most
// questions and silently misses those.

import { PDFParse } from "pdf-parse";
import type { LegalSource } from "../types";

const TIMEOUT_MS = 10_000;

/** The three arrangements, and how many results each may contribute. */
type Collection = "USCODE" | "PLAW" | "STATUTE";

type GovinfoResult = {
  title?: string;
  packageId?: string;
  granuleId?: string;
  dateIssued?: string;
  collectionCode?: string;
};

const STOP = new Set([
  "what", "when", "does", "will", "with", "from", "that", "this", "have",
  "under", "into", "about", "there", "their", "would", "could", "should", "can",
  "the", "and", "for", "are", "is", "a", "an", "of", "in", "to", "be",
]);

function keyTerms(query: string): string[] {
  return query
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 3 && !STOP.has(w));
}

// govinfo identifies a section by granule id, e.g.
// "USCODE-2024-title11-chap13-subchapI-sec1302". That is a package reference,
// NOT a citation — printing it in a document would be nonsense. Derive the real
// citation from it; if it cannot be parsed, emit none at all rather than
// something that merely looks like one.
export function citationFromGranule(granuleId: string | undefined): string | undefined {
  if (!granuleId) return undefined;
  const title = /-title([0-9]+[a-z]?)/i.exec(granuleId)?.[1];
  const section = /-sec([0-9]+[a-z0-9._-]*)$/i.exec(granuleId)?.[1];
  if (!title || !section) return undefined;
  return `${title} U.S.C. § ${section}`;
}

/**
 * "PLAW-117publ58" → "Pub. L. No. 117-58"; private laws use `pvtl` and cite as
 * "Priv. L. No. 117-58".
 *
 * PLAW search results carry no granule id AT ALL. Verified against the live API
 * on 3 August 2026, where every result returned `granuleId: null`. The package
 * id is the only identifier there is, so an Act's citation comes off it
 * or does not exist. Same rule as the Code above: no citation beats a plausible
 * one.
 */
export function citationFromPlawPackage(packageId: string | undefined): string | undefined {
  if (!packageId) return undefined;
  const m = /^PLAW-(\d{1,3})(publ|pvtl)(\d{1,4})$/i.exec(packageId.trim());
  if (!m) return undefined;
  return `${m[2].toLowerCase() === "pvtl" ? "Priv." : "Pub."} L. No. ${m[1]}-${m[3]}`;
}

/**
 * "STATUTE-119-Pg23" → "119 Stat. 23": volume and first page, which is how the
 * Statutes at Large is cited. Verified against the live API on 3 August 2026.
 */
export function citationFromStatuteGranule(granuleId: string | undefined): string | undefined {
  if (!granuleId) return undefined;
  const m = /^STATUTE-(\d{1,3})-Pg(\d{1,5})/i.exec(granuleId.trim());
  return m ? `${m[1]} Stat. ${m[2]}` : undefined;
}

/** The citation for a result, chosen by the arrangement it came from. */
function citationFor(
  collection: Collection,
  packageId: string | undefined,
  granuleId: string | undefined,
): string | undefined {
  if (collection === "PLAW") return citationFromPlawPackage(packageId);
  if (collection === "STATUTE") return citationFromStatuteGranule(granuleId);
  return citationFromGranule(granuleId);
}

/**
 * Appropriations Acts are law, so they are demoted rather than dropped.
 *
 * They are also why this provider searched the Code alone for so long: an
 * appropriations Act funds everything, so it matches almost any subject term,
 * and in a single ranked list they buried the provisions that actually answered
 * the question. Sorting them behind substantive Acts keeps them reachable
 * without letting them own the result set.
 */
function demoteAppropriations(results: GovinfoResult[]): GovinfoResult[] {
  const substantive: GovinfoResult[] = [];
  const appropriations: GovinfoResult[] = [];
  for (const r of results) {
    (/\bappropriat/i.test(r.title ?? "") ? appropriations : substantive).push(r);
  }
  return [...substantive, ...appropriations];
}

async function searchCollection(
  collection: Collection,
  terms: string[],
  key: string,
  take: number,
): Promise<LegalSource[]> {
  const res = await fetch(`https://api.govinfo.gov/search?api_key=${key}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      query: `collection:(${collection}) AND (${terms.join(" OR ")})`,
      pageSize: take,
      offsetMark: "*",
      sorts: [{ field: "score", sortOrder: "DESC" }],
    }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`govinfo ${collection} HTTP ${res.status}`);
  const data = (await res.json()) as { results?: GovinfoResult[] };
  const results = collection === "PLAW"
    ? demoteAppropriations(data.results ?? [])
    : (data.results ?? []);

  return results.slice(0, take).map((r, i) => ({
    id: `gi-${r.granuleId || r.packageId || `${collection}-${i}`}`,
    provider: "govinfo" as const,
    jurisdiction: "us" as const,
    type: "statute" as const,
    title: r.title || FALLBACK_TITLE[collection],
    citation: citationFor(collection, r.packageId, r.granuleId),
    date: r.dateIssued,
    // PLAW has no granule to point at, so its detail page is the package.
    url: r.granuleId
      ? `https://www.govinfo.gov/app/details/${r.packageId}/${r.granuleId}`
      : `https://www.govinfo.gov/app/details/${r.packageId}`,
    // govinfo search returns metadata only. Real text arrives later, per source,
    // through `fetchGranuleText`.
    excerpt: r.title || "",
  }));
}

const FALLBACK_TITLE: Record<Collection, string> = {
  USCODE: "United States Code provision",
  PLAW: "Act of Congress",
  STATUTE: "Statutes at Large entry",
};

/**
 * ONE CALL PER ARRANGEMENT, not one call spanning all three.
 *
 * `collection:(USCODE OR PLAW OR STATUTE)` reproduces the exact failure this
 * provider used to avoid by searching the Code alone: PLAW and STATUTE carry
 * full document text where USCODE carries sections, so they match on far more
 * terms, and a single ranked list came back as whole Acts with the Code sections
 * that answered the question pushed off the end. Separate calls with separate
 * caps mean no arrangement can crowd out another, which is what makes it safe to
 * search all three at once.
 *
 * The Code leads the merge because it is what a lawyer cites. The other two are
 * there for what the Code cannot carry: uncodified provisions, and the enacted
 * text that controls for titles not enacted into positive law.
 */
export async function searchUsStatutes(query: string, limit = 6): Promise<LegalSource[]> {
  const key = process.env.GOVINFO_API_KEY;
  if (!key) throw new Error("not_connected");

  // govinfo ANDs every term by default, and statutory vocabulary rarely matches
  // conversational phrasing ("disclaim" vs the Code's "reject"), so OR the
  // content terms and let relevance ranking sort it out.
  const terms = keyTerms(query);
  if (terms.length === 0) return [];

  // The Code takes half the budget; the two chronological arrangements share the
  // rest. Floors of one, so a small `limit` never silences an arrangement
  // entirely: returning nothing from PLAW reads as "no such Act", and that is
  // the one thing a sweep must never say when it simply had no room to look.
  const codeTake = Math.max(2, Math.ceil(limit / 2));
  const sideTake = Math.max(1, Math.floor(limit / 4));

  // One failing arrangement contributes nothing and does not take the others
  // down with it. ALL of them failing is a different thing entirely, and the
  // distinction is the whole point: an empty return travels up to the engine as
  // the `empty` status, which is the one status that means "this repository
  // answered, and there is no such law here". Swallowing three failures into an
  // empty array would tell a lawyer there is no federal statute on their
  // question when in truth nothing was ever successfully asked.
  const settled = await Promise.allSettled([
    searchCollection("USCODE", terms, key, codeTake),
    searchCollection("PLAW", terms, key, sideTake),
    searchCollection("STATUTE", terms, key, sideTake),
  ]);
  if (settled.every((r) => r.status === "rejected")) {
    const reason = settled[0].status === "rejected" ? settled[0].reason : undefined;
    throw new Error(`govinfo: every arrangement failed (${reason instanceof Error ? reason.message : String(reason)})`);
  }
  const [code, plaw, statute] = settled.map((r) => (r.status === "fulfilled" ? r.value : []));

  // Interleave rather than concatenate, so a long Code run cannot fill the limit
  // before the Act that enacted it is ever reached.
  const merged: LegalSource[] = [];
  for (let i = 0; i < Math.max(code.length, plaw.length, statute.length); i += 1) {
    if (code[i]) merged.push(code[i]);
    if (plaw[i]) merged.push(plaw[i]);
    if (statute[i]) merged.push(statute[i]);
  }
  return merged.slice(0, limit);
}

/**
 * A Code section fetched BY CITATION rather than found by searching.
 *
 * WHY THIS EXISTS. An Arizona Chapter 11 matter, phrased the way a client
 * describes it, retrieved 90 sources and `11 U.S.C. § 365` was not among any of
 * them — the governing provision, absent entirely. Searching harder does not fix
 * that: govinfo's relevance ranking returned Title 5 relocation-expense rules
 * for the literal phrase "unexpired lease", and no amount of filtering retrieves
 * a document nobody asked for. When the lawyer has already named the provision,
 * the honest thing is to go and fetch it.
 *
 * govinfo publishes a citation resolver for exactly this — /link/uscode/11/365
 * redirects to the granule and serves its text. Two things make it the right
 * door: it needs no API key, and the granule id it lands on is the same id the
 * search adapter builds its source ids from, so a targeted hit and a search hit
 * for the same section deduplicate instead of appearing twice.
 */
export async function fetchUsCodeSection(
  title: string,
  section: string,
  signal?: AbortSignal,
): Promise<LegalSource | null> {
  const res = await fetch(
    `https://www.govinfo.gov/link/uscode/${encodeURIComponent(title)}/${encodeURIComponent(section)}?link-type=html`,
    { redirect: "follow", signal: signal ?? AbortSignal.timeout(TIMEOUT_MS) },
  );
  // A citation the Code does not contain is an ANSWER, not a fault: the resolver
  // replies 400 for a section that does not exist. Throwing would surface
  // "govinfo link HTTP 400" to a lawyer who wrote a section number down wrong,
  // when the useful sentence is that no such provision was found.
  if (res.status === 400 || res.status === 404) return null;
  if (!res.ok) throw new Error(`govinfo link HTTP ${res.status}`);

  // The granule id is in the URL we landed on, not in the body.
  const granuleId = /\/([A-Z]+-\d{4}-title[^/]+?)\.htm?$/i.exec(res.url)?.[1];
  const html = await res.text();
  if (!granuleId) return null;

  const text = htmlToText(html);
  // The resolver answers with SOMETHING for a section that does not exist —
  // a title-level page rather than a 404 — so a thin body is a miss, not a hit.
  if (text.length < 200) return null;

  const packageId = /^([A-Z]+-\d{4}-title[0-9]+[a-z]?)/i.exec(granuleId)?.[1];
  return {
    id: `gi-${granuleId}`,
    provider: "govinfo",
    jurisdiction: "us",
    type: "statute",
    title: `${title} U.S.C. § ${section}`,
    citation: citationFromGranule(granuleId) ?? `${title} U.S.C. § ${section}`,
    url: `https://www.govinfo.gov/app/details/${packageId}/${granuleId}`,
    excerpt: text,
    // This is the exact granule the lawyer named, not a search snippet. The
    // common condensation stage may still rank and bound it, but must retain
    // enough later subsections for remedies and exceptions.
    textCompleteness: "full",
    retrievalMode: "targeted",
  };
}

function htmlToText(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * The full text of a Code section.
 *
 * govinfo search returns metadata only — no text at all — which is why the
 * section heading was being used as the "excerpt" and every US statute arrived
 * carrying seven characters. The granule `htm` endpoint returns the real thing:
 * measured at 55,420 characters of text for 11 U.S.C. § 365.
 */
/**
 * A source id back to the package, and the granule inside it where there is one.
 *
 * Each arrangement identifies its documents differently. Verified against the
 * live API on 3 August 2026:
 *   USCODE   package USCODE-2024-title11  granule USCODE-2024-title11-...-sec365
 *   STATUTE  package STATUTE-119          granule STATUTE-119-Pg23
 *   PLAW     package PLAW-117publ58       granule none at all
 *
 * PLAW returning no granule is why this reports a nullable granule instead of
 * assuming one: an Act's text hangs off its package, and the old package regex
 * (which required `-title` and a four-digit year) matched neither of the two new
 * arrangements, so both would have come back with no text at all.
 */
type Located = { packageId: string; granuleId: string | null; scanned: boolean };

function locate(sourceId: string): Located | null {
  const id = sourceId.replace(/^gi-/, "");
  if (/^PLAW-/i.test(id)) return { packageId: id, granuleId: null, scanned: false };
  const statute = /^(STATUTE-\d{1,3})-/i.exec(id);
  if (statute) return { packageId: statute[1], granuleId: id, scanned: true };
  const uscode = /^([A-Z]+-\d{4}-title[0-9]+[a-z]?)/i.exec(id);
  if (uscode) return { packageId: uscode[1], granuleId: id, scanned: false };
  return null;
}

/**
 * The Statutes at Large is scanned page images, so govinfo serves it as PDF and
 * nothing else: `/htm`, `/txt` and `/premis` all answer 400 on a STATUTE granule
 * where `/pdf` and `/mods` answer 200, verified against the live API on 3 August
 * 2026. Its text comes out of the PDF the same way the Scottish and Northern
 * Irish judgment providers get theirs.
 *
 * Bounded the same way they are. An unbounded parse of an arbitrary government
 * PDF is a way to lose the whole sweep to one enormous volume.
 */
const MAX_PDF_BYTES = 15 * 1024 * 1024;
const MAX_PDF_PAGES = 100;
const MAX_EXTRACTED_CHARS = 2_000_000;

async function scannedText(packageId: string, granuleId: string, key: string): Promise<string> {
  const res = await fetch(
    `https://api.govinfo.gov/packages/${packageId}/granules/${granuleId}/pdf?api_key=${key}`,
    { headers: { Accept: "application/pdf" }, signal: AbortSignal.timeout(20_000) },
  );
  if (!res.ok) throw new Error(`govinfo granule PDF HTTP ${res.status}`);
  if (Number(res.headers.get("content-length") ?? 0) > MAX_PDF_BYTES) return "";
  const bytes = await res.arrayBuffer();
  if (bytes.byteLength > MAX_PDF_BYTES) return "";

  const parser = new PDFParse({ data: new Uint8Array(bytes) });
  try {
    const result = await parser.getText({ first: MAX_PDF_PAGES });
    // Raw text, not passages: this function's contract is the whole document,
    // and the engine does its own chunking and ranking downstream.
    return result.text.slice(0, MAX_EXTRACTED_CHARS).replace(/\r/g, "").replace(/[ \t]+/g, " ").trim();
  } finally {
    await parser.destroy();
  }
}

export async function fetchGranuleText(sourceId: string): Promise<string> {
  const key = process.env.GOVINFO_API_KEY;
  if (!key) return "";
  const found = locate(sourceId);
  if (!found) return "";
  if (found.scanned && found.granuleId) return scannedText(found.packageId, found.granuleId, key);

  const path = found.granuleId
    ? `packages/${found.packageId}/granules/${found.granuleId}/htm`
    : `packages/${found.packageId}/htm`;
  const res = await fetch(`https://api.govinfo.gov/${path}?api_key=${key}`, {
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`govinfo granule HTTP ${res.status}`);
  return htmlToText(await res.text());
}

export function govinfoConnected(): { connected: boolean; detail: string } {
  return process.env.GOVINFO_API_KEY
    ? { connected: true, detail: "Authenticated" }
    : { connected: false, detail: "Add GOVINFO_API_KEY (free, instant at api.data.gov)" };
}
