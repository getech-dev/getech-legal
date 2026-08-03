import { PDFParse } from "pdf-parse";
import type { LegalSource } from "../types";
import { computationalUsePermitted } from "../licensing";
import { bestPassages, queryTerms } from "./query-terms";

const SITE = "https://www.judiciaryni.uk";
const SEARCH = `${SITE}/judicial-decisions`;
const MAX_PDF_BYTES = 15 * 1024 * 1024;
const MAX_PDF_PAGES = 100;
const MAX_EXTRACTED_CHARS = 2_000_000;
const FULL_TEXT_DEPTH = 1;

type SearchHit = { path: string; title: string; citation?: string; date?: string };
const excerptCache = new Map<string, Promise<string>>();

function decodeHtml(value: string): string {
  return value.replace(/&amp;/g, "&").replace(/&#0*39;|&apos;/g, "'")
    .replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/\s+/g, " ").trim();
}

function searchHits(html: string): SearchHit[] {
  const articles = html.match(/<article\b[^>]*class="[^"]*\bdecisions\b[^"]*"[\s\S]*?<\/article>/gi) ?? [];
  return articles.flatMap((article) => {
    const link = /<h3>\s*<a href="([^"]+)">([\s\S]*?)<\/a>/i.exec(article);
    if (!link) return [];
    const citation = /class="neutral-citation"[^>]*>([\s\S]*?)<\/span>/i.exec(article)?.[1];
    const date = /<time[^>]*datetime="([^"]+)"/i.exec(article)?.[1];
    return [{ path: link[1], title: decodeHtml(link[2].replace(/<[^>]+>/g, "")), citation: citation ? decodeHtml(citation.replace(/<[^>]+>/g, "")) : undefined, date: date?.slice(0, 10) }];
  });
}

async function officialPdfUrl(path: string): Promise<string | null> {
  const response = await fetch(new URL(path, SITE), { signal: AbortSignal.timeout(20_000) });
  if (!response.ok) return null;
  const html = await response.text();
  const match = /href="([^"]+\.pdf(?:\?[^"]*)?)"/i.exec(html);
  return match ? new URL(decodeHtml(match[1]), SITE).toString() : null;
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
    const paragraphs = result.text.slice(0, MAX_EXTRACTED_CHARS).replace(/\r/g, "").split(/\n\s*\n/)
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

export async function searchNorthernIrishCaseLaw(query: string, _forum?: string, limit = 4): Promise<LegalSource[]> {
  if (!computationalUsePermitted("judiciaryni")) throw new Error("not_licensed");
  const terms = queryTerms(query);
  if (terms.length === 0) return [];
  const url = new URL(SEARCH);
  url.searchParams.set("query_decisions", terms.slice(0, 8).join(" "));
  const response = await fetch(url, { signal: AbortSignal.timeout(20_000) });
  if (!response.ok) throw new Error(`Judiciary NI HTTP ${response.status}`);
  const hits = searchHits(await response.text()).slice(0, limit);
  const rows = await Promise.all(hits.map(async (hit, index) => {
    const pageUrl = new URL(hit.path, SITE).toString();
    const pdfUrl = await officialPdfUrl(hit.path);
    const excerpt = pdfUrl && index < FULL_TEXT_DEPTH ? await cachedPdfExcerpt(pdfUrl, terms) : "";
    return { hit, pageUrl, excerpt };
  }));
  return rows.map(({ hit, pageUrl, excerpt }) => ({
    id: `judiciaryni-${hit.path.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}`,
    provider: "judiciaryni" as const, jurisdiction: "uk" as const, type: "case" as const,
    title: hit.title, citation: hit.citation, date: hit.date, url: pageUrl, excerpt,
  }));
}

export function northernIrishCourtsConnected(): { connected: boolean; detail: string } {
  return { connected: true, detail: "Official Judiciary NI decisions index and judgment PDFs" };
}
