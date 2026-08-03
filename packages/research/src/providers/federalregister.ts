// Federal Register (Office of the Federal Register / GPO): federal rules as
// made. No API key required.
// Docs: https://www.federalregister.gov/developers/documentation/api/v1
//
// WHY THIS EXISTS ALONGSIDE eCFR. The eCFR carries the regulation as it reads
// today, arranged by subject. It carries nothing about how it came to read that
// way. The preamble in which an agency states what a rule means and answers the
// objections to it, the date the rule bites, and the CFR parts it amends are all
// Federal Register material, and a regulatory question frequently turns on one
// of them. This is the same relationship the Statutes at Large has to the Code:
// codified text on one side, the instrument as made on the other.
//
// FINAL RULES ONLY. `conditions[type][]=RULE` is not a tidiness filter, it is
// the line between law and not-law. A proposed rule is a proposal: it binds
// nobody, it frequently never takes effect, and it is often withdrawn or emerges
// changed. Putting one in front of a model that has been told everything it
// receives is authority is how a lawyer gets advised on a rule that does not
// exist. Notices are excluded for the same reason.
//
// govinfo also carries a Federal Register collection and was the obvious place
// to put this, since the key is already configured. It cannot do the job:
// checked against the live API on 3 August 2026, its search returns no field
// distinguishing a final rule from a proposed one (`docclass:(RULE)` matches
// nothing, `granuleClass:(RULE)` is a 500), and it exposes no volume or page, so
// no Federal Register citation can be built from it at all. This API returns
// both directly.

import type { LegalSource, SourceNote } from "../types";
import { PASSAGE_BUDGET } from "./query-terms";

const BASE = "https://www.federalregister.gov/api/v1/documents.json";
const TIMEOUT_MS = 10_000;

type FrAgency = { name?: string };
type FrCfrReference = { title?: number | string; part?: string | number };

type FrDocument = {
  document_number?: string;
  /** Already a citation, e.g. "91 FR 562". Not assembled by us. */
  citation?: string;
  title?: string;
  type?: string;
  publication_date?: string;
  effective_on?: string | null;
  abstract?: string | null;
  html_url?: string;
  agencies?: FrAgency[];
  cfr_references?: FrCfrReference[];
};

/**
 * Reader metadata, never evidence. See `SourceNote`.
 *
 * The effective date is here rather than in the excerpt because it changes what
 * a lawyer does and is not something a model should be paraphrasing out of prose
 * it half-read. Same for the CFR parts: they are the thread from this rule to
 * the codified text the eCFR provider already carries, which is a navigation
 * aid, not a proposition anyone should be citing.
 */
function ruleNotes(doc: FrDocument): SourceNote[] | undefined {
  const notes: SourceNote[] = [];

  // Null is normal and meaningful: a rule can be published without a single
  // effective date (staged compliance dates, or one set by a later document).
  // Saying nothing is honest; inventing "on publication" would not be.
  if (doc.effective_on) notes.push({ label: "Effective", value: doc.effective_on });

  const parts = (doc.cfr_references ?? [])
    .map((ref) => (ref.title && ref.part ? `${ref.title} C.F.R. pt. ${ref.part}` : ""))
    .filter(Boolean);
  if (parts.length > 0) notes.push({ label: "Amends", value: [...new Set(parts)].join("; ") });

  const agencies = (doc.agencies ?? []).map((a) => a.name).filter(Boolean) as string[];
  if (agencies.length > 0) notes.push({ label: "Agency", value: agencies.join(", ") });

  return notes.length > 0 ? notes : undefined;
}

export async function searchUsFederalRules(query: string, limit = 6): Promise<LegalSource[]> {
  const params = new URLSearchParams({
    "conditions[term]": query,
    per_page: String(limit),
    order: "relevance",
  });
  // Final rules only. See the header: this is the law/not-law line.
  params.append("conditions[type][]", "RULE");
  for (const field of [
    "document_number",
    "citation",
    "title",
    "type",
    "publication_date",
    "effective_on",
    "abstract",
    "html_url",
    "agencies",
    "cfr_references",
  ]) {
    params.append("fields[]", field);
  }

  const res = await fetch(`${BASE}?${params.toString()}`, {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  // A search matching nothing answers 200 with an empty list. A 404 here means
  // the query itself was rejected, which is a fault and not an absence of law.
  if (!res.ok) throw new Error(`Federal Register HTTP ${res.status}`);
  const data = (await res.json()) as { results?: FrDocument[] };

  return (data.results ?? []).slice(0, limit).map((doc, i) => ({
    id: `fr-${doc.document_number || i}`,
    provider: "federalregister" as const,
    jurisdiction: "us" as const,
    type: "regulation" as const,
    title: doc.title || "Federal Register rule",
    // The API publishes the citation, so there is nothing to derive and nothing
    // to get wrong. Absent on a small number of older documents, in which case
    // none is emitted rather than one assembled from volume and page.
    citation: doc.citation || undefined,
    date: doc.publication_date,
    url: doc.html_url || "https://www.federalregister.gov",
    // The abstract is the agency's own summary of the rule, which is real
    // content a model can reason from. An empty abstract stays empty: the title
    // alone would clear the usable-text floor and be miscounted as authority.
    excerpt: (doc.abstract ?? "").trim().slice(0, PASSAGE_BUDGET.maxChars),
    meta: ruleNotes(doc),
  }));
}

export function federalRegisterConnected(): { connected: boolean; detail: string } {
  return { connected: true, detail: "Public API — no key required (final rules only)" };
}
