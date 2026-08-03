import { PDFParse } from "pdf-parse";
import type { LegalSource } from "../types";
import { computationalUsePermitted } from "../licensing";
import { bestPassages, queryTerms } from "./query-terms";

const API = "https://api.pa.web.scotcourts.gov.uk/web/search";
const SITE = "https://www.scotcourts.gov.uk";
const MAX_PDF_BYTES = 15 * 1024 * 1024;
const MAX_PDF_PAGES = 100;
const MAX_EXTRACTED_CHARS = 2_000_000;
const FULL_TEXT_DEPTH = 2;
const excerptCache = new Map<string, Promise<string>>();

type SearchHit = { title?: string; documentLink?: string; date?: string; additionalDate?: string; court?: string[]; judges?: string[] };
type SearchResponse = { results?: SearchHit[] };

function courtFilter(forum?: string): string | undefined {
  const value = forum?.toLowerCase() ?? "";
  if (value.includes("court of session")) return "Court of Session";
  if (value.includes("high court of justiciary")) return "High Court of Justiciary";
  if (value.includes("sheriff appeal")) return "Sheriff Appeal Court Civil";
  if (value.includes("sheriff court")) return "Sheriff Court Civil";
  return undefined;
}

function neutralCitation(link: string): string | undefined {
  const match = /(?:^|\/)(\d{4})(csih|csoh)(\d{1,4})(?:[-_.\/]|$)/i.exec(link);
  return match ? `[${match[1]}] ${match[2].toUpperCase()} ${Number(match[3])}` : undefined;
}

function officialUrl(link: string): string | null {
  return link.startsWith("/media/") ? new URL(link, SITE).toString() : null;
}

async function pdfExcerpt(url: string, terms: string[]): Promise<string> {
  const response = await fetch(url, { headers: { Accept: "application/pdf" }, signal: AbortSignal.timeout(20_000) });
  if (!response.ok) return "";
  const declared = Number(response.headers.get("content-length") ?? 0);
  if (declared > MAX_PDF_BYTES) return "";
  const bytes = await response.arrayBuffer();
  if (bytes.byteLength > MAX_PDF_BYTES) return "";
  const parser = new PDFParse({ data: new Uint8Array(bytes) });
  try {
    const result = await parser.getText({ first: MAX_PDF_PAGES });
    const boundedText = result.text.slice(0, MAX_EXTRACTED_CHARS);
    const paragraphs = boundedText.replace(/\r/g, "").split(/\n\s*\n/)
      .map((text) => text.replace(/\s+/g, " ").trim()).filter((text) => text.length > 60);
    return bestPassages(paragraphs, terms);
  } finally {
    await parser.destroy();
  }
}

function cachedPdfExcerpt(url: string, terms: string[]): Promise<string> {
  const key = `${url}\u0000${terms.join(" ")}`;
  const existing = excerptCache.get(key);
  if (existing) return existing;
  const pending = pdfExcerpt(url, terms).catch(() => "");
  excerptCache.set(key, pending);
  return pending;
}

export async function searchScottishCaseLaw(query: string, forum?: string, limit = 6): Promise<LegalSource[]> {
  if (!computationalUsePermitted("scotcourts")) throw new Error("not_licensed");
  const terms = queryTerms(query);
  if (terms.length === 0) return [];
  const court = courtFilter(forum);
  const response = await fetch(API, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ query: terms.slice(0, 8).join(" "), filters: court ? [{ field: "Court", value: court }] : [], page: 1, indexType: "Judgments", category: "", limit: Math.max(limit, 10) }),
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) throw new Error(`Scottish Courts HTTP ${response.status}`);
  const payload = (await response.json()) as SearchResponse;
  const hits = (payload.results ?? []).map((hit) => ({ hit, url: officialUrl(hit.documentLink ?? "") }))
    .filter((row): row is { hit: SearchHit; url: string } => Boolean(row.hit.title && row.url)).slice(0, limit);
  const excerpts = await Promise.all(hits.map(({ url }, index) => index < FULL_TEXT_DEPTH ? cachedPdfExcerpt(url, terms) : ""));
  return hits.map(({ hit, url }, index) => ({
    id: `scotcourts-${(hit.documentLink ?? url).replace(/[^a-z0-9]+/gi, "-").toLowerCase()}`,
    provider: "scotcourts" as const, jurisdiction: "uk" as const, type: "case" as const,
    title: hit.title!, citation: neutralCitation(hit.documentLink ?? ""), court: hit.court?.join(", ") || undefined,
    date: (hit.additionalDate || hit.date || "").slice(0, 10) || undefined, url, excerpt: excerpts[index],
    meta: hit.judges?.length ? [{ label: "Judge", value: hit.judges.join(", ") }] : undefined,
  }));
}

export function scottishCourtsConnected(): { connected: boolean; detail: string } {
  return { connected: true, detail: "Official SCTS judgments API and PDFs" };
}
