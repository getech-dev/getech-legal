// A2AJ — Canadian case law WITH full text, from Access to Algorithmic Justice,
// a research project of Osgoode Hall and the Lincoln Alexander School of Law.
// No key required. Docs: https://api.a2aj.ca/docs
//
// LICENCE POSITION (decided 29 July 2026, by Ife, on the record).
//
// Every A2AJ document carries an `upstream_license` inherited from the court
// site it was scraped from. An audit of all 29 case datasets found 184,488 of
// 225,017 — 82% — carrying "non-commercial use and other restrictions",
// including SCC, ONCA, FC, FCA, TCC, BCCA and BCSC.
//
// This provider searches all of them anyway. The reasoning is that a judgment
// is public law, and a website's terms of use do not convert the Crown's
// material into the repository's property. That argument is strongest for the
// federally constituted courts, where the Reproduction of Federal Law Order
// permits reproduction without permission and without charge, and weakest for
// the provincial courts, whose King's Printers assert Crown copyright directly.
//
// So the restriction is NOT hidden — it is carried onto every record as reader
// metadata and shown on the desk, and `RESTRICT_TO_OPEN_LICENCE` below turns
// the conservative behaviour back on as a one-line change. Classification is
// read live from each record's own `upstream_license` rather than a hardcoded
// list, so it tracks the repository instead of drifting from it.
//
// What IS excluded is structural, not legal: a record with no citation to
// verify and no location to open fails this engine's contract whatever its
// licence says. Nothing here is excluded for being restricted.

import type { LegalSource, SourceNote } from "../types";
import { computationalUsePermitted } from "../licensing";
import { canliiConnected, checkCanliiCitation } from "./canlii";
import { bestPassages, queryTerms, stripTags } from "./query-terms";

const BASE = "https://api.a2aj.ca";
const SEARCH_TIMEOUT_MS = 20_000;
const FETCH_TIMEOUT_MS = 25_000;
/** How many hits get their full text pulled. One HTTP round trip each. */
const FULL_TEXT_DEPTH = 3;

/**
 * Flip to true to search only datasets whose upstream licence states no
 * restrictions. That is roughly 40,500 of 225,017 documents: the Nova Scotia
 * courts, the CHRT, and the three IRB collections.
 */
export const RESTRICT_TO_OPEN_LICENCE = false;

/** Every case dataset A2AJ publishes, with the court name it stands for. */
const COURT_NAME: Record<string, string> = {
  BCCA: "British Columbia Court of Appeal",
  BCSC: "Supreme Court of British Columbia",
  CART: "Canada Agricultural Review Tribunal",
  CHRT: "Canadian Human Rights Tribunal",
  CIRB: "Canada Industrial Relations Board",
  CITT: "Canadian International Trade Tribunal",
  CMAC: "Court Martial Appeal Court",
  CT: "Competition Tribunal",
  FC: "Federal Court",
  FCA: "Federal Court of Appeal",
  FPSLREB: "Federal Public Sector Labour Relations and Employment Board",
  NSCA: "Nova Scotia Court of Appeal",
  NSFC: "Nova Scotia Family Court",
  NSPC: "Nova Scotia Provincial Court",
  NSSC: "Nova Scotia Supreme Court",
  NSSM: "Nova Scotia Small Claims Court",
  OHSTC: "Occupational Health and Safety Tribunal Canada",
  OIC: "Information Commissioner of Canada",
  ONCA: "Ontario Court of Appeal",
  PSDPT: "Public Service Disclosure Protection Tribunal",
  RAD: "Refugee Appeal Division (IRB)",
  RLLR: "Refugee Law Lab Reporter (IRB)",
  RPD: "Refugee Protection Division (IRB)",
  SCC: "Supreme Court of Canada",
  SCT: "Specific Claims Tribunal Canada",
  SST: "Social Security Tribunal",
  TATC: "Transportation Appeal Tribunal of Canada",
  TCC: "Tax Court of Canada",
  YKCA: "Yukon Court of Appeal",
};

/** Datasets whose upstream licence states no restrictions. Audited July 2026. */
const OPEN_LICENCE = ["NSCA", "NSSC", "NSPC", "NSFC", "NSSM", "CHRT", "RAD", "RPD", "RLLR"];

const DATASETS = RESTRICT_TO_OPEN_LICENCE ? OPEN_LICENCE : Object.keys(COURT_NAME);

/**
 * A stable, model-friendly id.
 *
 * Deliberately NOT reversible. An earlier version parsed the citation back out
 * of the id, which forced a `YYYY COURT N` shape and silently dropped the
 * Competition Tribunal ("2024 Comp Trib 4") and the CITT ("CITT NQ-2025-003") —
 * 5,975 documents lost to a regex, not to a licence. The citation is always in
 * hand where it is needed, so the id only has to be unique, stable, and easy
 * for a model to echo back without a typo.
 */
function idOf(citation: string): string {
  const slug = citation
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug ? `a2aj-${slug}` : "";
}

/**
 * Where the reader goes to check this. Court sites where A2AJ recorded one;
 * otherwise the repository's own record, which is the exact text the engine
 * reasoned from.
 *
 * The fallback exists for RAD and RPD — 20,885 IRB decisions released without
 * licensing restrictions, but held as bare files ("3590891.txt") with an IRB
 * file number instead of a neutral citation. Refugee practice identifies those
 * decisions by file number, so the citation is real to the people who use it;
 * only the public web page is missing. Linking the repository record is honest
 * about what it is, and beats discarding 20,885 usable decisions.
 */
function sourceUrl(rawUrl: unknown, citation: string): { url: string; official: boolean } {
  if (typeof rawUrl === "string" && /^https?:\/\//i.test(rawUrl.trim())) {
    return { url: rawUrl.trim(), official: true };
  }
  return {
    url: `${BASE}/fetch?citation=${encodeURIComponent(citation)}&doc_type=cases`,
    official: false,
  };
}

/**
 * Reader metadata, never evidence — see `SourceNote`.
 *
 * The licence line is the point of this provider's design. A lawyer deciding
 * whether to lean on a decision should be able to see, per document, what the
 * repository says about reuse, rather than trusting a blanket claim made once
 * in a comment.
 */
function notes(dataset: string, licence: string | undefined, official: boolean): SourceNote[] {
  const out: SourceNote[] = [];
  const text = (licence ?? "").trim();

  if (!text) {
    out.push({ label: "Licence", value: "Not stated by the repository" });
  } else if (/non-commerc/i.test(text)) {
    out.push({ label: "Licence", value: "Upstream terms restrict commercial use" });
  } else {
    out.push({ label: "Licence", value: "No upstream restrictions stated" });
  }

  if (!official) {
    out.push({ label: "Source", value: "Unofficial copy — no public court page" });
  }
  out.push({ label: "Collection", value: dataset });
  return out;
}

type SearchRow = {
  dataset?: string;
  citation_en?: string;
  document_date_en?: string;
  url_en?: string;
  snippet?: string;
  upstream_license?: string;
};

type FetchRow = {
  name_en?: string;
  unofficial_text_en?: string;
  citing_cases_count?: number;
};

export async function searchCaOpenCaseLaw(query: string, limit = 6): Promise<LegalSource[]> {
  const terms = queryTerms(query);
  if (terms.length === 0) return [];

  const url =
    `${BASE}/search?query=${encodeURIComponent(terms.slice(0, 8).join(" "))}` +
    `&search_type=full_text&doc_type=cases&size=${Math.min(Math.max(limit, 1), 50)}` +
    `&dataset=${DATASETS.join(",")}`;

  const res = await fetch(url, {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(SEARCH_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`A2AJ search HTTP ${res.status}`);
  const data = (await res.json()) as { results?: SearchRow[] };

  const hits = (data.results ?? [])
    .map((row) => {
      const citation = (row.citation_en ?? "").trim();
      const id = idOf(citation);
      const dataset = (row.dataset ?? "").toUpperCase();
      // No citation is the one disqualifier left. A record the verifier cannot
      // name is a record this engine cannot stand behind.
      if (!id || !citation) return null;
      return { row, id, citation, dataset, ...sourceUrl(row.url_en, citation) };
    })
    .filter((hit): hit is NonNullable<typeof hit> => hit !== null)
    .slice(0, limit);

  if (hits.length === 0) return [];

  const deepened = await Promise.all(
    hits.map((hit, i) =>
      i < FULL_TEXT_DEPTH
        ? fullText(hit.citation, terms).catch(() => null)
        : Promise.resolve(null),
    ),
  );

  const sources = hits.map((hit, i) => {
    const deep = deepened[i];
    return {
      id: hit.id,
      provider: "a2aj" as const,
      jurisdiction: "ca" as const,
      type: "case" as const,
      // Search results carry no case name — only the full-text call does. Where
      // it was not pulled, the citation stands in, which is what a lawyer would
      // recognise the decision by anyway. IRB decisions have no name at all.
      title: deep?.name || hit.citation,
      citation: hit.citation,
      court: COURT_NAME[hit.dataset],
      date: (hit.row.document_date_en ?? "").slice(0, 10) || undefined,
      url: hit.url,
      // A search snippet is a highlight fragment — often a handful of words
      // around the match. It is genuine judgment text so it is passed through,
      // but it will usually sit under MIN_USABLE_EXCERPT and be counted as
      // carrying no usable text. That is the honest outcome, and nothing is
      // padded to clear the floor.
      excerpt: deep?.text || stripTags(hit.row.snippet ?? ""),
      meta: notes(hit.dataset, hit.row.upstream_license, hit.official),
      citedBy: deep?.citedBy,
    };
  });

  // A2AJ supplies the text; CanLII independently confirms identity and adds
  // canonical metadata under its issued metadata-only API authorization.
  if (!canliiConnected().connected || !computationalUsePermitted("canlii")) return sources;

  const enrichOne = async (source: LegalSource, index: number): Promise<LegalSource> => {
    const hit = hits[index];
    const check = await checkCanliiCitation(source.citation ?? "", hit.dataset);
    if (check.status === "unverified") {
      return {
        ...source,
        meta: [...(source.meta ?? []), { label: "CanLII", value: "Citation not verified" }],
      };
    }
    if (check.status === "not_found") {
      return {
        ...source,
        meta: [...(source.meta ?? []), { label: "CanLII", value: "No matching record returned" }],
      };
    }
    return {
      ...source,
      meta: [
        ...(source.meta ?? []),
        { label: "CanLII", value: "Citation confirmed" },
        ...(check.case?.title && check.case.title !== source.title
          ? [{ label: "CanLII title", value: check.case.title }]
          : []),
        ...(check.case?.decisionDate && check.case.decisionDate !== source.date
          ? [{ label: "CanLII date", value: check.case.decisionDate }]
          : []),
      ],
    };
  };

  // Keep metadata lookups bounded. CanLII's citator endpoint ignores resultCount
  // and returned 6,147 Hryniak records in a live test, so it is deliberately
  // withheld until a server-bounded access pattern exists. A2AJ's lightweight
  // citedBy count remains the ranking signal.
  const enriched: LegalSource[] = [];
  for (let index = 0; index < sources.length; index += 1) {
    enriched.push(await enrichOne(sources[index], index));
  }
  return enriched;
}

/**
 * The passages of a judgment that speak to the question, plus the case name and
 * citation count that only this endpoint returns.
 */
async function fullText(
  citation: string,
  terms: string[],
): Promise<{ name?: string; text: string; citedBy?: number } | null> {
  const res = await fetch(
    `${BASE}/fetch?citation=${encodeURIComponent(citation)}&doc_type=cases&output_language=en`,
    { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) },
  );
  if (!res.ok) return null;
  const data = (await res.json()) as { results?: FetchRow[] };
  const row = data.results?.[0];
  if (!row) return null;

  const body = (row.unofficial_text_en ?? "").trim();
  if (!body) return null;

  const paragraphs = body
    .split(/\n+/)
    .map((p) => p.trim())
    .filter(Boolean);

  return {
    name: (row.name_en ?? "").trim() || undefined,
    text: bestPassages(paragraphs, terms),
    citedBy: typeof row.citing_cases_count === "number" ? row.citing_cases_count : undefined,
  };
}

export function a2ajConnected(): { connected: boolean; detail: string } {
  return {
    connected: true,
    detail: RESTRICT_TO_OPEN_LICENCE
      ? `Open-licence datasets only — ${DATASETS.length} of 29 (no key required)`
      : `All ${DATASETS.length} collections — licence shown per document (no key required)`,
  };
}
