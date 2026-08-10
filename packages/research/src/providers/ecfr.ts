// eCFR — US federal regulations search. No API key required.
// Docs: https://www.ecfr.gov/developers/documentation/api/v1

import type { LegalSource } from "../types";
import { PASSAGE_BUDGET } from "./query-terms";

const TIMEOUT_MS = 10_000;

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
): Promise<LegalSource | null> {
  const t = title.trim();
  const p = provision.trim();
  if (!/^\d{1,2}$/.test(t) || !/^\d[0-9A-Za-z.\-]*$/.test(p)) return null;
  const results = await searchUsRegulations(`${t} CFR ${p}`, 10);
  const normalise = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const wanted = normalise(`${t} CFR ${p}`);
  return results.find((source) => normalise(source.citation ?? "") === wanted) ?? null;
}

function stripTags(s: string): string {
  return s.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
}

export function ecfrConnected(): { connected: boolean; detail: string } {
  return { connected: true, detail: "Public API — no key required" };
}
