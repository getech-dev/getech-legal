// Find Case Law (The National Archives) — UK judgments and tribunal decisions,
// published under the Open Justice Licence. No key required.
//
// Search is the public Atom feed; judgment text is Akoma Ntoso XML at the same
// URI with /data.xml. Every entry carries its Neutral Citation Number and the
// slug that citation maps to, which is what makes the verifier below possible:
// the NCN → URL mapping is deterministic, so a citation can be checked against
// the archive itself rather than against a model's memory.
//
// LICENCE — READ BEFORE RE-ENABLING THE SWEEP.
//
// The Open Justice Licence permits commercial use and permits building this
// material into a product. It does not permit what this file does. The licence
// says: "This licence does not cover: computational analysis of the Information
// (including indexing by search engines)", and The National Archives' own
// permission page names the activities that captures — "natural language
// processing of judgment text", "text mining across large numbers of
// judgments", and "building services or products using AI or large language
// models". Programmatic search plus passage extraction plus a model call is all
// three at once.
//
// So `searchUkCaseLaw` refuses before it opens a socket. Not throttled, not
// degraded: no request. An exclusion cannot be complied with halfway.
//
// The licence for computational analysis is free and there is a published route
// to it — see FIND_CASE_LAW_COMPUTATIONAL_LICENCE in ../licensing.ts. Flip that
// one constant when it is granted and this provider returns to service unchanged.
//
// CITATION VERIFICATION IS DELIBERATELY LEFT ON. `resolveUkNeutralCitation`
// fetches one named judgment to answer "does this citation exist" — the same
// act as a lawyer opening a single judgment by its citation, which the Open
// Justice Licence does cover, and it performs no analysis of the text. Keeping
// it live means a fabricated UK citation is still caught while the sweep is off.

import type { LegalSource } from "../types";
import { computationalUsePermitted } from "../licensing";
import { bestPassages, decodeEntities, queryTerms, stripTags } from "./query-terms";

const BASE = "https://caselaw.nationalarchives.gov.uk";
const SEARCH_TIMEOUT_MS = 20_000;
const JUDGMENT_TIMEOUT_MS = 20_000;
// How many of the ranked hits get their full text pulled for an excerpt. The
// rest keep a metadata excerpt — the cost is one HTTP round trip each.
const FULL_TEXT_DEPTH = 4;

type Hit = {
  title: string;
  url: string;
  xmlUrl: string;
  ncn: string;
  court: string;
  date: string;
};

export async function searchUkCaseLaw(query: string, limit = 6): Promise<LegalSource[]> {
  // Before the query is even built. The engine turns this into a `not_licensed`
  // sweep, which the UI reports as withheld rather than as an empty result — a
  // lawyer must never read "no UK authority" when the truth is "we did not look".
  if (!computationalUsePermitted("findcaselaw")) throw new Error("not_licensed");

  const terms = queryTerms(query);
  if (terms.length === 0) return [];

  const url = `${BASE}/atom.xml?query=${encodeURIComponent(terms.slice(0, 8).join(" "))}&order=relevance`;
  const res = await fetch(url, {
    headers: { Accept: "application/atom+xml" },
    signal: AbortSignal.timeout(SEARCH_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`Find Case Law HTTP ${res.status}`);
  const feed = await res.text();

  const hits: Hit[] = [];
  for (const block of feed.match(/<entry>[\s\S]*?<\/entry>/g) ?? []) {
    const title = /<title>([^<]*)<\/title>/.exec(block)?.[1];
    const ncnMatch = /<tna:identifier[^>]*type="ukncn"[^>]*>([^<]+)</.exec(block);
    const url = /<link[^>]*href="([^"]+)"[^>]*rel="alternate"\s*\/>/.exec(block)?.[1];
    const xmlUrl = /<link[^>]*href="([^"]+)"[^>]*type="application\/akn\+xml"/.exec(block)?.[1];
    if (!title || !ncnMatch || !url) continue;
    hits.push({
      title: decodeEntities(title),
      url,
      xmlUrl: xmlUrl ?? `${url}/data.xml`,
      ncn: decodeEntities(ncnMatch[1]).trim(),
      court: decodeEntities(/<author><name>([^<]*)<\/name>/.exec(block)?.[1] ?? "").trim(),
      date: (/<published>([^<]+)<\/published>/.exec(block)?.[1] ?? "").slice(0, 10),
    });
    if (hits.length >= limit) break;
  }
  if (hits.length === 0) return [];

  // Pull full text for the top few in parallel; a judgment that will not load
  // still belongs in the evidence set with its metadata excerpt.
  const excerpts = await Promise.all(
    hits.map((hit, i) =>
      i < FULL_TEXT_DEPTH
        ? judgmentExcerpt(hit.xmlUrl, terms).catch(() => "")
        : Promise.resolve(""),
    ),
  );

  return hits.map((hit, i) => ({
    id: `fcl-${slugOfNcn(hit.ncn) ?? hit.ncn.replace(/[^A-Za-z0-9]+/g, "-")}`,
    provider: "findcaselaw" as const,
    jurisdiction: "uk" as const,
    type: "case" as const,
    title: hit.title,
    citation: hit.ncn,
    court: hit.court || undefined,
    date: hit.date || undefined,
    url: hit.url,
    // The judgment XML either gave us passages or it did not. Restating the
    // case name and court is a description of the source, not the source —
    // long enough to pass the usable-text floor and be miscounted as an
    // authority the model can reason from.
    excerpt: excerpts[i] || "",
  }));
}

/** The passages of a judgment that speak to the question, not its first page. */
async function judgmentExcerpt(xmlUrl: string, terms: string[]): Promise<string> {
  const res = await fetch(xmlUrl, { signal: AbortSignal.timeout(JUDGMENT_TIMEOUT_MS) });
  if (!res.ok) return "";
  const xml = await res.text();

  // Judgments embed a stylesheet and a metadata block ahead of the text; both
  // would otherwise score as prose and land in the evidence block as CSS.
  const body = xml
    .replace(/<style[\s\S]*?<\/style>/g, " ")
    .replace(/<meta[\s\S]*?<\/meta>/g, " ")
    .replace(/<proprietary[\s\S]*?<\/proprietary>/g, " ");

  const paragraphs = (body.match(/<p\b[^>]*>[\s\S]*?<\/p>/g) ?? []).map(stripTags);
  return bestPassages(paragraphs, terms);
}

/**
 * Neutral citation → archive slug. The scheme is fixed:
 *   [2015] UKSC 72        → uksc/2015/72
 *   [2011] EWHC 3422 (Ch) → ewhc/ch/2011/3422
 *   [2020] EWCA Civ 1     → ewca/civ/2020/1
 * Courts outside these families return null, which the verifier treats as
 * unverifiable rather than false — a mapping we have not confirmed must not be
 * allowed to call a real citation fake.
 */
export function slugOfNcn(cite: string): string | null {
  const c = cite.trim().replace(/\s+/g, " ");

  // [2011] EWHC 3422 (Ch) — division follows the number.
  const ewhc = /^\[(\d{4})\]\s+(EWHC|UKUT|UKFTT|EWCOP)\s+(\d{1,5})\s+\(([A-Za-z]{1,8})\)$/i.exec(c);
  if (ewhc) {
    return `${ewhc[2].toLowerCase()}/${ewhc[4].toLowerCase()}/${ewhc[1]}/${ewhc[3]}`;
  }

  // [2020] EWCA Civ 1 — division precedes the number.
  const ewca = /^\[(\d{4})\]\s+(EWCA)\s+(Civ|Crim)\s+(\d{1,5})$/i.exec(c);
  if (ewca) {
    return `${ewca[2].toLowerCase()}/${ewca[3].toLowerCase()}/${ewca[1]}/${ewca[4]}`;
  }

  // [2015] UKSC 72 — no division.
  const plain = /^\[(\d{4})\]\s+(UKSC|UKPC|EWFC|EWCC|UKIPTRIB)\s+(\d{1,5})$/i.exec(c);
  if (plain) {
    return `${plain[2].toLowerCase()}/${plain[1]}/${plain[3]}`;
  }

  return null;
}

/**
 * Does this neutral citation exist in the archive?
 *   true  — resolved
 *   false — the archive has no such judgment
 *   null  — cannot say (unmapped court, pre-coverage year, or lookup failed)
 *
 * The year floor matters. Find Case Law's collection thins out before the early
 * 2000s, so a 404 on an older citation is at least as likely to mean "not
 * digitised" as "invented". Those return null, and the verifier drops the
 * finding as unverified rather than branding a real authority a fabrication.
 */
export async function resolveUkNeutralCitation(cite: string): Promise<boolean | null> {
  const slug = slugOfNcn(cite);
  if (!slug) return null;

  const year = Number(/\[(\d{4})\]/.exec(cite)?.[1] ?? 0);
  const withinCoverage = year >= 2003;

  try {
    const res = await fetch(`${BASE}/${slug}/data.xml`, {
      signal: AbortSignal.timeout(SEARCH_TIMEOUT_MS),
    });
    if (res.ok) return true;
    if (res.status === 404) return withinCoverage ? false : null;
    return null;
  } catch {
    return null;
  }
}

export function findCaseLawConnected(): { connected: boolean; detail: string } {
  // `connected` stays true: the archive is reachable and needs no key. What is
  // missing is permission, not connectivity, and conflating the two would have
  // this read as a configuration problem someone could fix with an API token.
  return {
    connected: true,
    detail: computationalUsePermitted("findcaselaw")
      ? "Open Justice Licence + computational analysis licence"
      : "Withheld — computational analysis needs a separate licence from The National Archives",
  };
}
