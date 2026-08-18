// eCFR — US federal regulations search. No API key required.
// Docs: https://www.ecfr.gov/developers/documentation/api/v1

import type { LegalSource } from "../types";
import { PASSAGE_BUDGET } from "./query-terms";

const TIMEOUT_MS = 10_000;
// Exact sections can put operative response duties well after definitions.
// Regulation X § 1024.35 is the measured case: an 8,000-character pre-cut
// removed subsections (e) and (f) before the shared ranker could select them.
// Keep a bounded 20k input here; condenseLongSource then selects at most 12k.
const TARGETED_PROVISION_CHARS = 20_000;

/**
 * A CFR reference is either a PART ("12 CFR pt. 1026") or a SECTION inside one
 * ("12 CFR § 1026.1"). The eCFR ancestry endpoint takes them on different query
 * parameters and 404s if you use the wrong one, so the distinction is not
 * cosmetic — it decides whether a real regulation is reported as real.
 */
export type CfrNode = { kind: "part" | "section"; value: string };

/**
 * Does this CFR part or section exist?
 *   true  — resolved · false — no such node · null — cannot say
 *
 * The ancestry endpoint answers exactly this question: it returns the chain of
 * containers above a node and 404s when the node does not exist.
 *
 * Verified against the live API on 30 July 2026:
 *   ?section=1910.1200 → 200   ?section=9999.9999 → 404
 *   ?part=1026         → 200   ?section=1026      → 404  ← the bug this fixes
 *
 * That last line is why the `kind` argument exists. Every CFR reference used to
 * be sent as a section, so "12 C.F.R. pt. 1026" — Regulation Z, which plainly
 * exists — came back 404 and the verifier reported a real regulation as
 * fabricated. Branding real authority fake is the worse of the two failures: a
 * missed fabrication is caught by the lawyer reading the memo, whereas a
 * wrongly-deleted authority is invisible.
 *
 * Dated two weeks back on purpose: the current edition is assembled daily and
 * "today" is occasionally not yet published, which would turn a real regulation
 * into an unverifiable one.
 */
export async function resolveCfrNode(title: string, node: CfrNode): Promise<boolean | null> {
  const t = title.trim();
  const v = node.value.trim();
  if (!/^\d{1,2}$/.test(t) || !/^\d[0-9A-Za-z.\-]*$/.test(v)) return null;

  const on = new Date(Date.now() - 14 * 24 * 60 * 60 * 1_000).toISOString().slice(0, 10);
  try {
    const res = await fetch(
      `https://www.ecfr.gov/api/versioner/v1/ancestry/${on}/title-${t}.json` +
        `?${node.kind}=${encodeURIComponent(v)}`,
      { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(TIMEOUT_MS) },
    );
    if (res.ok) return true;
    if (res.status === 404) return false;
    return null;
  } catch {
    return null;
  }
}

type EcfrResult = {
  starts_on?: string;
  hierarchy?: {
    title?: string;
    part?: string;
    section?: string;
  };
  hierarchy_headings?: {
    title?: string;
    part?: string;
    section?: string;
  };
  headings?: {
    title?: string;
    part?: string;
    section?: string;
  };
  full_text_excerpt?: string;
};

export async function searchUsRegulations(query: string, limit = 6): Promise<LegalSource[]> {
  const url = `https://www.ecfr.gov/api/search/v1/results?query=${encodeURIComponent(
    query,
  )}&per_page=${limit}&order=relevance`;
  const res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!res.ok) throw new Error(`eCFR HTTP ${res.status}`);
  const data = (await res.json()) as { results?: EcfrResult[] };
  const results = data.results ?? [];

  return results.slice(0, limit).map((r, i) => {
    const h = r.hierarchy ?? {};
    const title = h.title ?? "";
    const part = h.part ?? "";
    const section = h.section ?? "";
    const label = stripTags(
      r.headings?.section || r.headings?.part || r.hierarchy_headings?.section || "Regulation",
    );
    // "C.F.R." with points, matching the govinfo side's "11 U.S.C. § 365" —
    // a memo that cites "11 U.S.C." and "12 CFR" in adjacent footnotes looks
    // like two people wrote it.
    const cite = section
      ? `${title} C.F.R. § ${section}`
      : part
        ? `${title} C.F.R. pt. ${part}`
        : `${title} C.F.R.`;
    const url = section
      ? `https://www.ecfr.gov/current/title-${title}/section-${section}`
      : `https://www.ecfr.gov/current/title-${title}${part ? `/part-${part}` : ""}`;
    return {
      id: `ecfr-${section || part || i}`,
      provider: "ecfr" as const,
      jurisdiction: "us" as const,
      type: "regulation" as const,
      title: `${cite} — ${label}`,
      citation: cite,
      date: r.starts_on,
      url,
      excerpt: stripTags(r.full_text_excerpt || "").slice(0, PASSAGE_BUDGET.maxChars),
    };
  });
}

/** Resolve a CFR section into retrieved regulatory text for the targeted lane. */
export async function fetchCfrProvision(
  title: string,
  provision: string,
  signal?: AbortSignal,
): Promise<LegalSource | null> {
  const t = title.trim();
  const p = provision.trim();
  if (!/^\d{1,2}$/.test(t) || !/^\d[0-9A-Za-z.\-]*$/.test(p)) return null;
  // Search excerpts are ranked by keywords and do not reliably include an
  // exact citation even when the section exists (1024.35 was the measured
  // failure). The versioner full endpoint accepts an exact section selector
  // and returns the operative XML, so targeted retrieval should use it
  // directly rather than infer nonexistence from search ranking.
  const on = new Date(Date.now() - 14 * 24 * 60 * 60 * 1_000).toISOString().slice(0, 10);
  const url = `https://www.ecfr.gov/api/versioner/v1/full/${on}/title-${t}.xml?section=${encodeURIComponent(p)}`;
  const timeout = AbortSignal.timeout(TIMEOUT_MS);
  const res = await fetch(url, {
    headers: { Accept: "application/xml" },
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`eCFR full-text HTTP ${res.status}`);
  const xml = await res.text();
  const text = extractCfrXmlText(xml);
  if (text.length < 40) return null;
  const heading = stripTags(xml.match(/<HEAD[^>]*>([\s\S]*?)<\/HEAD>/i)?.[1] ?? "Regulation");
  const citation = `${t} C.F.R. § ${p}`;
  return {
    id: `ecfr-${t}-${p}`,
    provider: "ecfr",
    jurisdiction: "us",
    type: "regulation",
    title: `${citation} — ${heading}`,
    citation,
    date: on,
    url: `https://www.ecfr.gov/current/title-${t}/section-${p}`,
    // Directly named provisions need their operative later paragraphs (the
    // acknowledgment, response and extension deadlines in § 1024.35 occur
    // well after the error definitions). The tighter search-result passage
    // budget is inappropriate for this exact targeted fetch.
    excerpt: text.slice(0, TARGETED_PROVISION_CHARS),
    textCompleteness: text.length <= TARGETED_PROVISION_CHARS ? "full" : "passage",
    retrievalMode: "targeted",
  };
}

/** Convert the official eCFR section XML into model-readable evidence text. */
export function extractCfrXmlText(xml: string): string {
  return stripTags(xml)
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_whole, decimal: string) => String.fromCodePoint(Number(decimal)))
    .replace(/&#x([0-9a-f]+);/gi, (_whole, hex: string) => String.fromCodePoint(Number.parseInt(hex, 16)))
    .replace(/\s+/g, " ")
    .trim();
}

function stripTags(s: string): string {
  return s.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
}

export function ecfrConnected(): { connected: boolean; detail: string } {
  return { connected: true, detail: "Public API — no key required" };
}
