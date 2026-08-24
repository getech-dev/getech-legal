// legislation.gov.uk — UK primary legislation (Acts) and secondary legislation
// (Statutory Instruments). No key required.
//
// Two steps, mirroring the Justice Laws adapter: the Atom search feed
// (/all/data.feed?text=) full-text searches the corpus and returns matching
// DOCUMENTS; we then pull the best documents as CLML XML and extract the
// individual PROVISIONS whose text answers the question. A whole Act is not
// evidence — a section is.
//
// Provision URLs are taken from the XML's own DocumentURI attribute rather than
// assembled by us, so a source always points at the provision the text came
// from, whatever the Act's numbering scheme (regnal years and all).

import { readFile, rename, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createHash } from "node:crypto";
import type { LegalSource, SourceNote } from "../types";
import { PASSAGE_BUDGET, decodeEntities, queryTerms, scoreText, stripTags } from "./query-terms";

const FEED_URL = "https://www.legislation.gov.uk/all/data.feed";
const FEED_TIMEOUT_MS = 20_000;
// Whole Acts are large (the Insolvency Act 1986 is ~5MB) and their server is
// slow under load; one success populates the cache for the day. The ceiling is
// deliberately well inside the engine's per-sweep timeout: better to lose one
// document to the clock than to have a slow document cost the whole sweep.
const DOC_TIMEOUT_MS = 15_000;
// Documents pulled in full per search. Two covers the Act and its rules — the
// usual shape of a UK answer — without paying for a third multi-megabyte fetch.
const DOCS_PER_SEARCH = 2;
const DOC_TTL_MS = 12 * 60 * 60 * 1000;
const MAX_DOC_CHARS = 4_000_000;
// A citation-targeted provision is already the lawyer's selected authority, so
// cutting it to the generic search-passage budget can remove a later remedy or
// limitation subsection. TUPE reg. 15's filing rule begins after character
// 5,600, for example. Eight thousand keeps a complete ordinary provision while
// remaining bounded inside the synthesis evidence ceiling.
const TARGETED_PROVISION_CHARS = 8_000;

// Words that appear in half the corpus and would drag every ranking towards
// the same handful of general statutes.
const UK_STOP = ["england", "wales", "scotland", "kingdom", "united", "britain", "british"];

// Three layers, because a UK document is multi-megabyte and every layer removes
// a different way of paying for it twice:
//   memory   — same document, same process
//   in-flight — same document, two searches running at once (the engine issues
//               more than one phrasing per sweep, and they collide constantly)
//   disk     — same document after a restart, which is what makes the very
//              first search of a deployment fast instead of ~13s
const docCache = new Map<string, { at: number; xml: string }>();
const docInFlight = new Map<string, Promise<string>>();

type FeedEntry = {
  idUri: string;
  title: string;
  xmlUrl: string;
  mainType: string;
  year: string;
};

export async function searchUkLegislation(query: string, limit = 6): Promise<LegalSource[]> {
  const terms = queryTerms(query, UK_STOP);
  if (terms.length === 0) return [];

  const entries = await searchFeed(terms);
  if (entries.length === 0) return [];

  // The feed already ranks by relevance; a title hit is a strong enough extra
  // signal to reorder, so combine the two rather than trusting either alone.
  const ranked = entries
    .map((entry, position) => ({
      entry,
      rank: scoreText(entry.title, terms, 2) - position * 0.1,
    }))
    .sort((a, b) => b.rank - a.rank)
    .slice(0, DOCS_PER_SEARCH)
    .map((r) => r.entry);

  // Together, not one after the other: these are the two slowest calls in the
  // sweep, and running them in sequence made the first search of a process pay
  // for both. A document that fails or times out still contributes itself,
  // which is real, citable authority — just not down to the provision.
  const perDoc = Math.ceil(limit / ranked.length);
  const batches = await Promise.all(
    ranked.map((entry) =>
      extractProvisions(entry, terms, perDoc).catch(() => [documentLevelSource(entry)]),
    ),
  );
  return batches.flat().slice(0, limit);
}

async function searchFeed(terms: string[]): Promise<FeedEntry[]> {
  const url = `${FEED_URL}?text=${encodeURIComponent(terms.slice(0, 6).join(" "))}`;
  const res = await fetch(url, {
    headers: { Accept: "application/atom+xml" },
    signal: AbortSignal.timeout(FEED_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`legislation.gov.uk HTTP ${res.status}`);
  const xml = await res.text();

  const entries: FeedEntry[] = [];
  for (const block of xml.match(/<entry>[\s\S]*?<\/entry>/g) ?? []) {
    const idUri = /<id>([^<]+)<\/id>/.exec(block)?.[1];
    const title = /<title>([^<]*)<\/title>/.exec(block)?.[1];
    const xmlUrl = /<link[^>]*type="application\/xml"[^>]*href="([^"]+)"/.exec(block)?.[1];
    if (!idUri || !title || !xmlUrl) continue;
    entries.push({
      idUri: https(idUri),
      title: decodeEntities(title),
      xmlUrl: https(xmlUrl),
      mainType: /<ukm:DocumentMainType\s+Value="([^"]+)"/.exec(block)?.[1] ?? "",
      year: /<ukm:Year\s+Value="([^"]+)"/.exec(block)?.[1] ?? "",
    });
  }
  return entries;
}

async function fetchDoc(url: string): Promise<string> {
  const cached = docCache.get(url);
  if (cached && Date.now() - cached.at < DOC_TTL_MS) return cached.xml;

  // Two phrasings of the same question routinely want the same Act. Without
  // this, they each pull five megabytes of it at the same time.
  const inFlight = docInFlight.get(url);
  if (inFlight) return inFlight;

  const job = loadDoc(url).finally(() => docInFlight.delete(url));
  docInFlight.set(url, job);
  return job;
}

async function loadDoc(url: string): Promise<string> {
  const path = diskPath(url);
  try {
    const info = await stat(path);
    if (Date.now() - info.mtimeMs < DOC_TTL_MS) {
      const xml = await readFile(path, "utf8");
      if (xml.length > 0) {
        docCache.set(url, { at: Date.now(), xml });
        return xml;
      }
    }
  } catch {
    // No usable copy on disk — fetch it below.
  }

  const res = await fetch(url, { signal: AbortSignal.timeout(DOC_TIMEOUT_MS) });
  if (!res.ok) throw new Error(`legislation XML HTTP ${res.status}`);
  const xml = (await res.text()).slice(0, MAX_DOC_CHARS);
  docCache.set(url, { at: Date.now(), xml });
  void cacheToDisk(path, xml);
  return xml;
}

/**
 * Write, then rename. A plain write leaves a half-written file readable while
 * it is still being written, and a truncated Act parses to no provisions at
 * all — the silent-empty-sweep failure again, this time self-inflicted.
 */
async function cacheToDisk(path: string, xml: string): Promise<void> {
  const staging = `${path}.${process.pid}.tmp`;
  try {
    await writeFile(staging, xml);
    await rename(staging, path);
  } catch {
    // A cache that cannot be written is a slow sweep, not a broken one.
  }
}

function diskPath(url: string): string {
  return join(tmpdir(), `getech-legislation-${createHash("sha1").update(url).digest("hex")}.xml`);
}

/**
 * CLML provisions look like:
 *   <P1group><Title>Marginal note</Title>
 *     <P1 DocumentURI="…/section/25" id="section-25">
 *       <Pnumber>25</Pnumber><P1para><Text>…</Text></P1para></P1></P1group>
 * Score each on the question's terms, weighting the marginal note, and keep the
 * best — first-match order favours definitions over the operative provision.
 */
async function extractProvisions(
  entry: FeedEntry,
  terms: string[],
  perDoc: number,
): Promise<LegalSource[]> {
  const xml = await fetchDoc(entry.xmlUrl);
  const type = sourceType(entry.mainType);
  const scopes = extentScopes(xml);

  // Note the attribute-tolerant open tag: provisions carry commencement
  // metadata (<P1group RestrictStartDate="2017-04-06">), and a regex demanding
  // a bare tag silently matches nothing at all.
  //
  // matchAll rather than match, because the OFFSET is load-bearing: territorial
  // extent is declared on an ancestor, so a provision cannot be classified
  // without knowing where in the document it sits. See extentScopes.
  const candidates: { score: number; source: LegalSource }[] = [];
  for (const match of xml.matchAll(/<P1group[^>]*>[\s\S]*?<\/P1group>/g)) {
    const block = match[0];
    const uri = /<P1[^>]*DocumentURI="([^"]+)"/.exec(block)?.[1];
    if (!uri) continue;
    const provision = provisionOf(uri);
    if (!provision) continue;

    const heading = stripTags(/<Title[^>]*>([\s\S]*?)<\/Title>/.exec(block)?.[1] ?? "");
    const inForce = versionValidity(block);
    const body = stripTags(block.replace(/<Title[^>]*>[\s\S]*?<\/Title>/, " "));
    if (body.length < 60) continue;

    const score = scoreText(body, terms) + scoreText(heading, terms, 2);
    if (score < Math.min(2, terms.length)) continue;

    const extent = extentAt(scopes, match.index);
    const notes = [inForce, extentNote(extent)].filter((n): n is SourceNote => n !== undefined);

    const label = `${provision.label} ${provision.number}`;
    candidates.push({
      score,
      source: {
        id: `uk-${slugOf(uri)}`,
        provider: "legislation",
        jurisdiction: "uk",
        type,
        title: `${entry.title}, ${label}${heading ? ` — ${heading}` : ""}`,
        citation: `${entry.title}, ${label}`,
        date: entry.year,
        url: https(uri),
        excerpt: body.slice(0, PASSAGE_BUDGET.maxChars),
        extent,
        meta: notes.length > 0 ? notes : undefined,
      },
    });
  }

  return candidates
    .sort((a, b) => b.score - a.score)
    .slice(0, perDoc)
    .map((c) => c.source);
}

/**
 * When this version of the provision applies.
 *
 * CLML carries the window on the group tag:
 *   <P1group RestrictStartDate="2020-06-26" RestrictEndDate="2023-01-01">
 *
 * This is the validity period of the version legislation.gov.uk has published,
 * NOT a warranty that the provision is in force today — the site's own
 * "changes to legislation" caveat applies, since amendments not yet
 * incorporated will not appear here. Phrased as dates rather than a yes/no for
 * that reason, and shown to the reader only — never given to the model.
 */
function versionValidity(block: string): SourceNote | undefined {
  const open = /<(?:P1group|Schedule)[^>]*>/.exec(block)?.[0] ?? "";
  const start = /RestrictStartDate="([^"]+)"/.exec(open)?.[1];
  const end = /RestrictEndDate="([^"]+)"/.exec(open)?.[1];
  if (start && end) return { label: "In force", value: `${start} to ${end}` };
  if (start) return { label: "In force", value: `from ${start}` };
  if (end) return { label: "In force", value: `until ${end}` };
  return undefined;
}

/**
 * Where a provision applies, as the instrument itself declares it.
 *
 * WHY THIS IS NOT A HEURISTIC. `LegalSource.jurisdiction` says "uk", which is a
 * bucket of four legal systems, and guessing between them from an Act's title
 * or its URL slug is how a Birmingham warehouse matter came back citing The
 * Insolvency (Northern Ireland) Order 1989. CLML answers the question outright:
 * every structural element may carry RestrictExtent, whose value is a "+"-joined
 * list of the nations the element reaches — "E+W", "E+W+S", "E+W+S+N.I.", "S",
 * "N.I.".
 *
 * TWO THINGS THE REAL XML FORCED, both verified against the Insolvency Act 1986
 * on 31 July 2026:
 *
 *   1. IT IS INHERITED, NOT LOCAL. <P1group> and <P1> carry no RestrictExtent at
 *      all. Section 178 gets its extent from the enclosing <Pblock> — the
 *      crossheading literally named "disclaimer-england-and-wales-only". Reading
 *      the attribute off the provision's own tag finds nothing, every time.
 *
 *   2. ONE ACT HAS SEVERAL EXTENTS. <Body> declares E+W+S+N.I. and that Pblock
 *      narrows it to E+W+S. So s. 178 does NOT extend to Northern Ireland, which
 *      is precisely why the NI Order exists as a separate instrument — and it
 *      means extent has to be resolved per PROVISION, since provisions are what
 *      this adapter retrieves.
 *
 * The nearest declaring ancestor wins. Ranges are built by pairing each
 * container's own open and close tags with a depth counter, which is exact for
 * well-formed XML and needs no parser; in a properly nested document the
 * innermost enclosing range is simply the one that opened last.
 */
type ExtentScope = { start: number; end: number; extent: string };

/** Every CLML element observed to declare RestrictExtent, outermost first. */
const EXTENT_CONTAINERS = [
  "Legislation",
  "Body",
  "Group",
  "Part",
  "Chapter",
  "Pblock",
  "PsubBlock",
  "P1group",
  "Schedules",
  "Schedule",
  "ScheduleBody",
];

export function extentScopes(xml: string): ExtentScope[] {
  const scopes: ExtentScope[] = [];
  for (const name of EXTENT_CONTAINERS) {
    const token = new RegExp(`<${name}(?:\\s[^>]*?)?(/)?>|</${name}>`, "g");
    const open: { at: number; extent?: string }[] = [];
    for (const m of xml.matchAll(token)) {
      if (m[0].startsWith("</")) {
        const frame = open.pop();
        if (frame?.extent) {
          scopes.push({ start: frame.at, end: m.index + m[0].length, extent: frame.extent });
        }
        continue;
      }
      // A self-closing element encloses nothing, so it can scope nothing.
      if (m[1] === "/") continue;
      open.push({ at: m.index, extent: /RestrictExtent="([^"]+)"/.exec(m[0])?.[1] });
    }
  }
  return scopes;
}

/** The declared extent of whatever sits at this offset, from the nearest ancestor. */
export function extentAt(scopes: ExtentScope[], offset: number): string | undefined {
  let best: ExtentScope | undefined;
  for (const scope of scopes) {
    if (scope.start > offset || offset >= scope.end) continue;
    if (!best || scope.start > best.start) best = scope;
  }
  return best?.extent;
}

const EXTENT_NATIONS: Record<string, string> = {
  E: "England",
  W: "Wales",
  S: "Scotland",
  "N.I.": "Northern Ireland",
};

/**
 * The extent as a lawyer reads it. Shown on the desk only — like every other
 * SourceNote it never reaches the model, which reasons from provision text.
 */
function extentNote(extent: string | undefined): SourceNote | undefined {
  if (!extent) return undefined;
  const names = extent
    .split("+")
    .map((token) => EXTENT_NATIONS[token.trim()])
    .filter(Boolean);
  if (names.length === 0) return undefined;
  const value =
    names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
  return { label: "Extends to", value };
}

/**
 * A named provision fetched BY CITATION rather than found by searching.
 *
 * The counterpart to govinfo's fetchUsCodeSection, and it exists for the same
 * reason: when the lawyer has already told us which provision governs, ranking
 * a full-text search is a worse way of getting it than asking for it.
 *
 * Two calls, because legislation.gov.uk has no single citation endpoint. The
 * title feed resolves "Insolvency Act 1986" to /ukpga/1986/45, then the
 * provision is fetched directly. The provision WORD differs by instrument — an
 * Act has sections, an Order has articles, Rules have rules — and the citation
 * a lawyer writes does not reliably say which, so the candidates are tried in
 * turn. Only on a miss, and only three at worst.
 */
export async function fetchUkProvision(
  instrument: string,
  provision: string,
  signal?: AbortSignal,
): Promise<LegalSource | null> {
  // The instrument the lawyer named, not merely the first thing the feed lists:
  // a title search for "Insolvency Act 1986" also returns the 2020 regulations
  // that amend it, and citing those as the Act would be a serious error.
  const wanted = instrument.trim().toLowerCase();
  let docUri: string | undefined;
  let docTitle = instrument;
  let mainType = "";
  let year = "";
  // The title feed does not return every Order by exact title. Pin only official
  // identifiers we have verified, then keep the exact-title feed for the open
  // universe. This makes the targeted lane work for NI Orders without fuzzy
  // matching an amending instrument.
  if (wanted === "insolvency (northern ireland) order 1989") {
    docUri = "https://www.legislation.gov.uk/id/nisi/1989/2405";
    mainType = "NorthernIrelandOrderInCouncil";
    year = "1989";
  } else if (wanted === "transfer of undertakings (protection of employment) regulations 2006") {
    // Official identifier verified against legislation.gov.uk. The title feed
    // calls this instrument "The Transfer ... Regulations 2006"; retaining
    // exact-title matching everywhere else avoids selecting an amending SI,
    // while this pin prevents the leading article from making TUPE unresolvable.
    docUri = "https://www.legislation.gov.uk/id/uksi/2006/246";
    docTitle = "Transfer of Undertakings (Protection of Employment) Regulations 2006";
    mainType = "UnitedKingdomStatutoryInstrument";
    year = "2006";
  } else if (wanted === "renting homes (wales) act 2016") {
    // Official Welsh Act identifier verified against legislation.gov.uk. The
    // generic /all title feed does not reliably return Acts of Senedd Cymru,
    // so the core Welsh housing regime needs the same exact verified pin used
    // for NI Orders and TUPE above.
    docUri = "https://www.legislation.gov.uk/id/anaw/2016/1";
    docTitle = "Renting Homes (Wales) Act 2016";
    mainType = "WelshNationalAssemblyAct";
    year = "2016";
  } else if (wanted === "regulation (ec) no 593/2008 (rome i)") {
    // Official retained-EU-law identifier. The title feed is not a reliable
    // citation resolver for EU instruments, but legislation.gov.uk publishes
    // the UK version and individual article endpoints under this exact id.
    docUri = "https://www.legislation.gov.uk/id/eur/2008/593";
    docTitle = "Regulation (EC) No 593/2008 (Rome I)";
    mainType = "EuropeanUnionRegulation";
    year = "2008";
  } else {
    const feed = await fetch(
      `${FEED_URL}?title=${encodeURIComponent(instrument)}`,
      { headers: { Accept: "application/atom+xml" }, signal: signal ?? AbortSignal.timeout(FEED_TIMEOUT_MS) },
    );
    if (!feed.ok) throw new Error(`legislation.gov.uk HTTP ${feed.status}`);
    const feedXml = await feed.text();
    for (const block of feedXml.match(/<entry>[\s\S]*?<\/entry>/g) ?? []) {
      const title = decodeEntities(/<title>([^<]*)<\/title>/.exec(block)?.[1] ?? "");
      if (title.trim().toLowerCase() !== wanted) continue;
      docUri = /<id>([^<]+)<\/id>/.exec(block)?.[1];
      docTitle = title;
      mainType = /<ukm:DocumentMainType\s+Value="([^"]+)"/.exec(block)?.[1] ?? "";
      year = /<ukm:Year\s+Value="([^"]+)"/.exec(block)?.[1] ?? "";
      break;
    }
  }
  if (!docUri) return null;

  const base = https(docUri).replace("/id/", "/").replace(/\/+$/, "");
  const hraScheduleArticle = wanted === "human rights act 1998"
    ? /^sch(?:edule)?\.?\s*1\s*,?\s*art(?:icle)?\.?\s*(10|11)$/i.exec(provision.trim())
    : null;
  if (hraScheduleArticle) {
    // Schedule 1 publishes each Convention article as a chapter rather than a
    // section/article endpoint. These two official chapter identifiers were
    // verified against the Act's CLML and keep the targeted source confined to
    // the exact domestic text engaged by expression and assembly research.
    const article = hraScheduleArticle[1];
    const chapter = article === "10" ? "9" : "10";
    const res = await fetch(`${base}/schedule/1/part/I/chapter/${chapter}/data.xml`, {
      signal: signal ?? AbortSignal.timeout(DOC_TIMEOUT_MS),
    });
    if (!res.ok) return null;
    const xml = await res.text();
    const match = /<Chapter\b[^>]*>[\s\S]*?<\/Chapter>/.exec(xml);
    const uri = match ? /<Chapter\b[^>]*DocumentURI="([^"]+)"/.exec(match[0])?.[1] : undefined;
    if (!match || !uri) return null;
    const body = stripTags(match[0]);
    if (body.length < 60) return null;
    return {
      id: `uk-${slugOf(uri)}`,
      provider: "legislation",
      jurisdiction: "uk",
      type: sourceType(mainType),
      title: `${docTitle}, Sch. 1, art. ${article}`,
      citation: `${docTitle}, Sch. 1, art. ${article}`,
      date: year,
      url: https(uri),
      excerpt: body.slice(0, TARGETED_PROVISION_CHARS),
    };
  }
  const schedule = /^sch(?:edule)?\.?\s*(.+)$/i.exec(provision.trim());
  const provisionNumber = schedule?.[1] ?? provision;
  const provisionWords = schedule ? ["schedule"] : ["section", "article", "regulation", "rule", "schedule"];
  for (const word of provisionWords) {
    const res = await fetch(`${base}/${word}/${encodeURIComponent(provisionNumber)}/data.xml`, {
      signal: signal ?? AbortSignal.timeout(DOC_TIMEOUT_MS),
    });
    if (!res.ok) continue;
    const xml = await res.text();
    const match = word === "schedule"
      ? /<Schedule\b[^>]*>[\s\S]*?<\/Schedule>/.exec(xml)
      : /<P1group[^>]*>[\s\S]*?<\/P1group>/.exec(xml);
    const uri = match
      ? word === "schedule"
        ? /<Schedule\b[^>]*DocumentURI="([^"]+)"/.exec(match[0])?.[1]
        : /<P1[^>]*DocumentURI="([^"]+)"/.exec(match[0])?.[1]
      : undefined;
    if (!match || !uri) continue;

    const heading = stripTags(/<Title[^>]*>([\s\S]*?)<\/Title>/.exec(match[0])?.[1] ?? "");
    const body = stripTags(match[0].replace(/<Title[^>]*>[\s\S]*?<\/Title>/, " "));
    if (body.length < 60) continue;

    const extent = extentAt(extentScopes(xml), match.index);
    const notes = [versionValidity(match[0]), extentNote(extent)].filter(
      (n): n is SourceNote => n !== undefined,
    );
    const label = provisionOf(uri) ?? { label: schedule ? "Sch." : "s.", number: provisionNumber };
    const citation = `${docTitle}, ${label.label} ${label.number}`;
    return {
      id: `uk-${slugOf(uri)}`,
      provider: "legislation",
      jurisdiction: "uk",
      type: sourceType(mainType),
      title: `${citation}${heading ? ` — ${heading}` : ""}`,
      citation,
      date: year,
      url: https(uri),
      excerpt: body.slice(0, TARGETED_PROVISION_CHARS),
      extent,
      meta: notes.length > 0 ? notes : undefined,
    };
  }
  return null;
}

function documentLevelSource(entry: FeedEntry): LegalSource {
  return {
    id: `uk-${slugOf(entry.idUri)}`,
    provider: "legislation",
    jurisdiction: "uk",
    type: sourceType(entry.mainType),
    title: entry.title,
    citation: entry.title,
    date: entry.year,
    url: entry.idUri.replace("/id/", "/"),
    // Document-level hit with no provision text retrieved. An empty excerpt is
    // the truth; boilerplate about the Act would be long enough to pass the
    // usable-text floor and be miscounted as an authority.
    excerpt: "",
  };
}

/**
 * Acts are statutes; everything else legislation.gov.uk carries under the
 * "instrument", "order" and "rules" families is secondary legislation, which
 * this engine models as a regulation.
 */
function sourceType(mainType: string): LegalSource["type"] {
  return /Act$/.test(mainType) ? "statute" : "regulation";
}

/**
 * The provision's designation, read off its own URL rather than out of the
 * <Pnumber> element. Two reasons: the URL names the KIND of provision, which
 * differs by instrument (an Act has sections, Rules have rules, an Order has
 * articles), and it carries the full compound number — /rule/19.4/ is rule
 * 19.4, where the element alone reports "19".
 *
 * URLs may end with a version date (/section/317/2026-07-16), so the provision
 * segment is matched anywhere in the path and the last one wins.
 */
function provisionOf(uri: string): { label: string; number: string } | null {
  const matches = [...uri.matchAll(/\/(section|regulation|article|rule|paragraph|schedule)\/([^/]+)/g)];
  const last = matches.at(-1);
  if (!last) return null;

  const labels: Record<string, string> = {
    section: "s.",
    regulation: "reg.",
    article: "art.",
    rule: "r.",
    paragraph: "para.",
    schedule: "Sch.",
  };
  return { label: labels[last[1]] ?? "s.", number: last[2] };
}

function slugOf(uri: string): string {
  return uri
    .replace(/^https?:\/\/(www\.)?legislation\.gov\.uk\//, "")
    .replace(/^id\//, "")
    .replace(/\/+$/, "")
    .replace(/[^A-Za-z0-9]+/g, "-");
}

function https(url: string): string {
  return url.replace(/^http:\/\//, "https://");
}

export function legislationConnected(): { connected: boolean; detail: string } {
  return { connected: true, detail: "Public Atom + XML — no key required" };
}
