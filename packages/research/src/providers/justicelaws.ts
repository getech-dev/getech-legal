// Justice Laws (Government of Canada) — federal consolidated statutes as XML.
// No key required. Index: /eng/XML/Legis.xml lists every act with its code.
// We match the question against act titles, pull the act XML, and extract the
// sections whose text matches the query terms.

import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import type { LegalSource } from "../types";
import { PASSAGE_BUDGET } from "./query-terms";

const INDEX_URL = "https://laws-lois.justice.gc.ca/eng/XML/Legis.xml";
const INDEX_TTL_MS = 12 * 60 * 60 * 1000;
const INDEX_DISK_PATH = join(tmpdir(), "getech-justicelaws-index.json");

type ActEntry = { code: string; title: string };

let indexCache: { at: number; acts: ActEntry[] } | null = null;
let indexInFlight: Promise<ActEntry[]> | null = null;
const actXmlCache = new Map<string, { at: number; xml: string }>();

async function loadIndex(): Promise<ActEntry[]> {
  if (indexCache && Date.now() - indexCache.at < INDEX_TTL_MS) return indexCache.acts;
  // Share one in-flight fetch across concurrent sweeps — the index is ~5MB.
  if (!indexInFlight) {
    indexInFlight = fetchIndex().finally(() => {
      indexInFlight = null;
    });
  }
  return indexInFlight;
}

async function fetchIndex(): Promise<ActEntry[]> {
  // Disk cache first — one 5MB pull per half-day, shared across restarts.
  try {
    const raw = await readFile(INDEX_DISK_PATH, "utf8");
    const parsed = JSON.parse(raw) as { at: number; acts: ActEntry[] };
    if (Date.now() - parsed.at < INDEX_TTL_MS && parsed.acts.length > 0) {
      indexCache = parsed;
      return parsed.acts;
    }
  } catch {
    // No disk cache yet — fetch fresh below.
  }
  const res = await fetch(INDEX_URL, { signal: AbortSignal.timeout(60_000) });
  if (!res.ok) throw new Error(`Justice Laws index HTTP ${res.status}`);
  const xml = await res.text();

  // Entries look like:
  // <Act><UniqueId>C-46</UniqueId>...<Language>eng</Language>...<Title>Criminal Code</Title>...</Act>
  const acts: ActEntry[] = [];
  const itemRe = /<Act>([\s\S]*?)<\/Act>/g;
  let m: RegExpExecArray | null;
  while ((m = itemRe.exec(xml)) !== null) {
    const item = m[1];
    if (!/<Language>eng<\/Language>/.test(item)) continue;
    const code = /<UniqueId>([^<]+)<\/UniqueId>/.exec(item)?.[1];
    const title = /<Title>([^<]+)<\/Title>/.exec(item)?.[1];
    if (code && title) acts.push({ code, title: decodeEntities(title) });
  }
  if (acts.length === 0) throw new Error("Justice Laws index parsed to zero acts");
  indexCache = { at: Date.now(), acts };
  void writeFile(INDEX_DISK_PATH, JSON.stringify(indexCache)).catch(() => {});
  return acts;
}

function decodeEntities(s: string): string {
  return s
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#8217;|&rsquo;/g, "’")
    .replace(/&quot;/g, '"');
}

function terms(query: string): string[] {
  return query
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 3 && !STOP.has(w));
}

const STOP = new Set([
  "what", "when", "does", "will", "with", "from", "that", "this", "have",
  "under", "into", "about", "there", "their", "would", "could", "should",
  "case", "cases", "canada", "canadian", "federal", "statute", "statutes", "law", "laws",
]);

export async function searchCaStatutes(query: string, limit = 5): Promise<LegalSource[]> {
  const acts = await loadIndex();
  const qTerms = terms(query);
  if (qTerms.length === 0) return [];

  // Rank acts by how many query terms appear in the title.
  const ranked = acts
    .map((a) => {
      const t = a.title.toLowerCase();
      const score = qTerms.reduce((s, w) => s + (t.includes(w) ? 1 : 0), 0);
      return { ...a, score };
    })
    .filter((a) => a.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3);

  if (ranked.length === 0) return [];

  const out: LegalSource[] = [];
  for (const act of ranked) {
    try {
      const sections = await extractSections(act, qTerms, Math.ceil(limit / ranked.length));
      out.push(...sections);
    } catch {
      // One act failing to parse should not sink the sweep.
      out.push({
        id: `jl-${act.code}`,
        provider: "justicelaws",
        jurisdiction: "ca",
        type: "statute",
        title: act.title,
        // The act body failed to parse, so its chapter could not be read —
        // the short title alone is an incomplete citation but not a wrong one.
        citation: act.title,
        url: `https://laws-lois.justice.gc.ca/eng/acts/${act.code}/`,
        // The act body could not be parsed, so we have NO text. Saying so with
        // an empty excerpt keeps it out of the authority count; a sentence
        // describing the act would read as evidence and be counted as one.
        excerpt: "",
      });
    }
    if (out.length >= limit) break;
  }
  return out.slice(0, limit);
}

/**
 * The act's official chapter citation, read from its own XML.
 *
 * Justice Laws distinguishes the two cases, and getting them the wrong way
 * round produces a citation that is confidently wrong:
 *   · ConsolidatedNumber only  → in the 1985 revision → "RSC 1985, c B-3"
 *   · AnnualStatuteNumber too  → enacted since        → "SC 2018, c 16"
 * The Cannabis Act carries ConsolidatedNumber "C-24.5" AND AnnualStatuteNumber
 * "16"; it is cited as SC 2018, c 16, never as RSC 1985, c C-24.5.
 *
 * When the year of an annual statute cannot be read with confidence, this
 * returns undefined and the caller falls back to the short title alone. An
 * incomplete citation is recoverable; a wrong one is not.
 */
function officialCitation(xml: string): string | undefined {
  const identification = /<Identification[\s\S]*?<\/Identification>/.exec(xml)?.[0] ?? xml.slice(0, 8_000);
  const chapter = /<Chapter[^>]*>[\s\S]*?<\/Chapter>/.exec(identification)?.[0] ?? identification;

  // An annual statute wins outright: the Act was enacted after the 1985
  // revision, so the revised chapter (where one exists at all) is a finding
  // aid rather than the citation.
  //   <AnnualStatuteId revised-statute="no">
  //     <AnnualStatuteNumber>20</AnnualStatuteNumber><YYYY>1992</YYYY>
  const annualBlock = /<AnnualStatuteId[^>]*>([\s\S]*?)<\/AnnualStatuteId>/.exec(chapter)?.[1];
  if (annualBlock) {
    const number = /<AnnualStatuteNumber[^>]*>([^<]+)</.exec(annualBlock)?.[1]?.trim();
    const year = /<YYYY[^>]*>\s*(\d{4})\s*</.exec(annualBlock)?.[1];
    return number && year ? `SC ${year}, c ${number}` : undefined;
  }

  // Otherwise the consolidated chapter — but only where Justice Laws marks it
  // official. The Corrections and Conditional Release Act carries
  // ConsolidatedNumber "C-44.6" with official="no"; citing it as RSC 1985,
  // c C-44.6 would be wrong.
  const consolidated = /<ConsolidatedNumber([^>]*)>([^<]+)</.exec(chapter);
  if (consolidated && !/official\s*=\s*"no"/i.test(consolidated[1])) {
    return `RSC 1985, c ${consolidated[2].trim()}`;
  }
  return undefined;
}

async function extractSections(
  act: ActEntry,
  qTerms: string[],
  perAct: number,
): Promise<LegalSource[]> {
  const cached = actXmlCache.get(act.code);
  let xml: string;
  if (cached && Date.now() - cached.at < INDEX_TTL_MS) {
    xml = cached.xml;
  } else {
    // Their server throttles repeat pulls hard; give act bodies a long leash —
    // one success populates the in-process cache for the rest of the day.
    const res = await fetch(`https://laws-lois.justice.gc.ca/eng/XML/${act.code}.xml`, {
      signal: AbortSignal.timeout(45_000),
    });
    if (!res.ok) throw new Error(`act xml HTTP ${res.status}`);
    // Very large acts exist (Income Tax Act ~20MB) — cap what we scan.
    xml = (await res.text()).slice(0, 4_000_000);
    actXmlCache.set(act.code, { at: Date.now(), xml });
  }

  const chapter = officialCitation(xml);

  // Scan every section, rank by how many query terms land in it (weighted
  // towards the marginal note), and keep the best — first-match order favours
  // definitional boilerplate over the operative provision.
  type Candidate = { score: number; source: LegalSource };
  const candidates: Candidate[] = [];
  const sectionRe = /<Section[^>]*>([\s\S]*?)<\/Section>/g;
  let m: RegExpExecArray | null;
  while ((m = sectionRe.exec(xml)) !== null) {
    const body = m[1];
    const label = /<Label>([^<]+)<\/Label>/.exec(body)?.[1];
    const note = /<MarginalNote[^>]*>([\s\S]*?)<\/MarginalNote>/.exec(body)?.[1];
    const text = decodeEntities(
      body
        .replace(/<[^>]+>/g, " ")
        .replace(/\s+/g, " ")
        .trim(),
    );
    if (!label || text.length < 40) continue;
    const marginal = note ? decodeEntities(note.replace(/<[^>]+>/g, " ").trim()) : "";
    const lower = text.toLowerCase();
    const noteLower = marginal.toLowerCase();
    const hits = qTerms.reduce(
      (s, w) => s + (lower.includes(w) ? 1 : 0) + (noteLower.includes(w) ? 2 : 0),
      0,
    );
    if (hits >= Math.min(2, qTerms.length)) {
      candidates.push({
        score: hits,
        source: {
          id: `jl-${act.code}-s${label}`,
          provider: "justicelaws",
          jurisdiction: "ca",
          type: "statute",
          title: `${act.title}, s. ${label}${marginal ? ` — ${marginal}` : ""}`,
          // McGill form: short title, chapter, pinpoint.
          citation: chapter
            ? `${act.title}, ${chapter}, s ${label}`
            : `${act.title}, s ${label}`,
          url: `https://laws-lois.justice.gc.ca/eng/acts/${act.code}/page-1.html`,
          excerpt: text.slice(0, PASSAGE_BUDGET.maxChars),
        },
      });
    }
  }
  return candidates
    .sort((a, b) => b.score - a.score)
    .slice(0, perAct)
    .map((c) => c.source);
}

export function justiceLawsConnected(): { connected: boolean; detail: string } {
  return { connected: true, detail: "Public XML — no key required" };
}

// Warm the index the moment this module loads so the first user survey does
// not pay the ~30s cold fetch. Fire-and-forget; failures fall through to the
// normal in-request path.
void loadIndex().catch(() => {});
