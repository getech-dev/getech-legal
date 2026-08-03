// HUDOC — judgments of the European Court of Human Rights. No key required.
//
// Strasbourg is Council of Europe, not EU. It sits in the "eu" bucket because
// that is where a lawyer looks for it, but the label says ECHR everywhere it is
// shown so nobody reads a Convention judgment as EU law.
//
// The endpoint below is the one HUDOC's own front end calls. It is public and
// unauthenticated but undocumented, so it carries no stability guarantee — if
// it changes shape this sweep degrades to an error and the rest of the run
// continues without it, which is the correct failure for an evidence source.

import type { LegalSource, SourceNote } from "../types";
import { bestPassages, decodeEntities, queryTerms, stripTags } from "./query-terms";

const QUERY_URL = "https://hudoc.echr.coe.int/app/query/results";
const TEXT_URL = "https://hudoc.echr.coe.int/app/conversion/docx/html/body";
const TIMEOUT_MS = 25_000;
const FULL_TEXT_DEPTH = 2;

const ECHR_STOP = ["human", "rights", "convention", "article", "echr", "strasbourg"];

const SELECT = [
  "itemid",
  "docname",
  "appno",
  "ecli",
  "judgementdate",
  "conclusion",
  "article",
  "importance",
].join(",");

type Columns = Record<string, string | undefined>;

export async function searchEchrCaseLaw(query: string, limit = 6): Promise<LegalSource[]> {
  const terms = queryTerms(query, ECHR_STOP);
  if (terms.length === 0) return [];

  const relevant = await narrowingSearch(terms, limit);
  if (relevant.length === 0) return [];

  const excerpts = await Promise.all(
    relevant.map((row, i) =>
      i < FULL_TEXT_DEPTH && row.itemid
        ? judgmentExcerpt(row.itemid, terms).catch(() => "")
        : Promise.resolve(""),
    ),
  );

  return relevant.map((row, i) => {
    const name = caseName(decodeEntities(row.docname ?? "Untitled judgment"));
    const date = isoDate(row.judgementdate);
    return {
      id: `echr-${row.itemid ?? `x${i}`}`,
      provider: "hudoc" as const,
      jurisdiction: "eu" as const,
      type: "case" as const,
      title: name,
      // ECLI is the citable identifier; where HUDOC has none recorded, the
      // application number is what a Strasbourg citation actually turns on.
      citation: row.ecli || (row.appno ? `App. no. ${row.appno}` : undefined),
      court: "European Court of Human Rights",
      date,
      url: `https://hudoc.echr.coe.int/eng?i=${row.itemid ?? ""}`,
      // No manufactured excerpt. HUDOC's row metadata is real but it is not the
      // judgment's reasoning — presented as text it would clear the usable-text
      // floor and the model would paraphrase a disposition as though it were
      // the holding. It goes to the desk as metadata instead.
      excerpt: excerpts[i] || "",
      meta: rowNotes(row),
    };
  });
}

/**
 * HUDOC shouts: "CASE OF BIG BROTHER WATCH AND OTHERS v. THE UNITED KINGDOM".
 * A citation in a memo does not, so restore ordinary case and drop the "CASE OF"
 * prefix, which is HUDOC's label rather than part of the name.
 *
 * Only ALL-CAPS names are touched — a correctly cased one is left alone, and
 * particles that are conventionally lower case stay that way.
 */
const LOWER_WORDS = new Set(["and", "of", "the", "v", "v.", "in", "on", "for", "de", "van", "von"]);

export function caseName(raw: string): string {
  const trimmed = raw.replace(/^\s*CASE\s+OF\s+/i, "").trim();
  // The versus separator is lower case even in a SHOUTED name, so it has to be
  // excluded before asking whether the name is all caps — otherwise the single
  // "v." makes "BIG BROTHER WATCH v. THE UNITED KINGDOM" look mixed-case.
  const letters = trimmed.replace(/\bv\.?\b/gi, "").replace(/[^A-Za-z]/g, "");
  // Mixed case already — the source cased it properly, leave it be.
  if (letters && letters !== letters.toUpperCase()) return trimmed;

  const words = trimmed.toLowerCase().split(/\s+/);
  return words
    .map((word, i) => {
      // The respondent's name begins right after the versus separator, so it
      // is capitalised even when it starts with an article: "v The United
      // Kingdom", not "v the United Kingdom".
      const startsParty = i === 0 || /^v\.?$/.test(words[i - 1]);
      if (!startsParty && LOWER_WORDS.has(word)) return word === "v." ? "v" : word;
      return word.replace(/^[a-z]/, (c) => c.toUpperCase());
    })
    .join(" ")
    .replace(/\bV\.?\s/g, "v ");
}

/**
 * Which Convention articles the case engaged, and how it came out.
 *
 * Shown on the desk so a reader can judge whether a judgment is worth opening.
 * Never part of the evidence the model reads — see `SourceNote`.
 */
function rowNotes(row: Columns): SourceNote[] | undefined {
  const notes: SourceNote[] = [];
  const articles = (row.article ?? "").trim();
  if (articles) {
    notes.push({ label: "Articles", value: decodeEntities(articles).replace(/;/g, ", ") });
  }
  const conclusion = (row.conclusion ?? "").trim();
  if (conclusion) {
    notes.push({ label: "Conclusion", value: decodeEntities(conclusion).replace(/;/g, "; ") });
  }
  return notes.length > 0 ? notes : undefined;
}

/**
 * Space-separated terms are an implicit AND across the full text, so start
 * specific and widen only as far as necessary: all the question's terms, then
 * the three most distinctive, then two. The first rung that returns anything
 * wins.
 *
 * Coming back empty is the point. Most questions put to this engine have no
 * Strasbourg dimension at all, and an OR query would always find *something* —
 * a Convention judgment that happens to use the word "lease" is not authority
 * on disclaimer in bankruptcy. Reporting "nothing relevant" is an answer;
 * padding the evidence block with near-misses is how a research tool starts
 * lying politely.
 */
async function narrowingSearch(terms: string[], limit: number): Promise<Columns[]> {
  const rungs = [terms.slice(0, 6), terms.slice(0, 3), terms.slice(0, 2)];
  const tried = new Set<string>();

  for (const rung of rungs) {
    if (rung.length === 0) continue;
    const search = rung.join(" ");
    if (tried.has(search)) continue;
    tried.add(search);

    const rows = await hudocQuery(
      `contentsitename=ECHR AND (documentcollectionid2="JUDGMENTS") AND ((languageisocode="ENG")) AND (${search})`,
      limit,
    );
    if (rows.length > 0) return rows;
  }
  return [];
}

async function hudocQuery(query: string, length: number): Promise<Columns[]> {
  const url = `${QUERY_URL}?query=${encodeURIComponent(query)}&select=${SELECT}&sort=&start=0&length=${length}`;
  const res = await fetch(url, {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`HUDOC HTTP ${res.status}`);
  const data = (await res.json()) as { results?: { columns?: Columns }[] };
  return (data.results ?? []).map((r) => r.columns ?? {});
}

async function judgmentExcerpt(itemid: string, terms: string[]): Promise<string> {
  const res = await fetch(`${TEXT_URL}?library=ECHR&id=${encodeURIComponent(itemid)}`, {
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) return "";
  const html = (await res.text()).replace(/<style[\s\S]*?<\/style>/g, " ");
  const paragraphs = (html.match(/<p\b[^>]*>[\s\S]*?<\/p>/g) ?? []).map(stripTags);
  return bestPassages(paragraphs, terms);
}

/**
 * When the full text is not pulled, HUDOC's own metadata still says something
 * substantive: the operative conclusion and the Convention articles engaged.
 */

/** HUDOC returns "23/10/2018 00:00:00"; the citation layer wants ISO. */
function isoDate(raw: string | undefined): string | undefined {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})/.exec((raw ?? "").trim());
  return m ? `${m[3]}-${m[2]}-${m[1]}` : undefined;
}

/**
 * Does this Strasbourg ECLI exist? Same contract as the other resolvers:
 * true — resolved · false — no such judgment · null — lookup unavailable.
 */
export async function resolveEchrEcli(ecli: string): Promise<boolean | null> {
  try {
    const rows = await hudocQuery(`contentsitename=ECHR AND (ecli="${ecli.trim()}")`, 1);
    return rows.length > 0;
  } catch {
    return null;
  }
}

export function hudocConnected(): { connected: boolean; detail: string } {
  return { connected: true, detail: "Public HUDOC endpoint — no key required" };
}
