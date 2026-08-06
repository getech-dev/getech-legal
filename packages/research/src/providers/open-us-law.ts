// Open US Law: US STATE statutes and constitutions, held locally.
//
// This is the free replacement for the Vaquill commercial API, and the two are
// deliberately wired side by side so they can be compared on real questions
// before either is switched off. What it replaces, and what it does not:
//
//   statutes        2,038,247 sections, 53 jurisdictions   — replaced
//   constitutions       7,762 sections, 52 jurisdictions   — replaced
//   regulations                                            — NOT in this corpus
//   court rules                                            — NOT in this corpus
//
// The published snapshot carries statutes and constitutions only. Scrapers for
// state regulations (14 states) and court rules (6) exist in the same open
// repository and produce the rest, but that data is not here yet. Until it is,
// turning Vaquill off loses state regulatory reach — the corpus behind this
// provider cannot answer a regulation question at all.
//
// LEXICAL SEARCH ONLY, AND ITS LIMIT IS KNOWN. Postgres full-text matches words,
// not meaning. Measured on 2026-08-06: asked "residential lease security deposit
// refund" against Texas, six ranking strategies all failed to put
// Tex. Property Code § 92.103 ("Obligation to Refund") in the top six, because
// Chapter 92 (residential) and Chapter 93 (commercial) are written in nearly the
// same words and § 93.005 "Obligation to Refund Security Deposit" carries more
// of the query in its title while being the wrong law. Ranking cannot separate
// them; the distinction is semantic. Semantic retrieval is planned once the case
// law corpus lands so one vector index covers everything, and until then this
// provider is strongest on vocabulary a statute actually uses and weakest on a
// lay paraphrase of it.
//
// A DATED SNAPSHOT, NOT A LIVE FEED. Every result carries the snapshot version
// as a currency note, because statutes are amended continuously and act_status
// records what was true on the snapshot date, not today.
//
// Requires migrations 008 and 009.

import { database } from "@getech/database";
import type { LegalSource, SourceNote } from "../types";
import { PASSAGE_BUDGET } from "./query-terms";

/** The snapshot this provider reads. Bump when a new one is promoted. */
const SNAPSHOT = process.env.OPEN_US_LAW_SNAPSHOT || "v2026.07";

/**
 * Sections that are still law.
 *
 * `act_status` also carries repealed, expired, omitted, transferred, renumbered,
 * recodified and reserved. Only `in_force` is retrieved, for the same reason
 * vaquill.ts drops `not_good_law` rather than demoting it: the status travels as
 * `meta`, which is never shown to the model, so keeping a repealed section would
 * put its text in front of a model that has been told everything it receives is
 * authority, with nothing to say the legislature took it off the books.
 *
 * The cost is that a deliberately historical question cannot be answered here.
 * That is the right trade while the product's promise is current law.
 */
const IN_FORCE = "in_force";

/**
 * How a lawyer writes a forum, mapped to the two-letter code the corpus stores.
 * Kept local rather than imported from vaquill.ts so that provider can be
 * deleted without taking this one with it.
 */
const STATE_CODE: Record<string, string> = {
  alabama: "al", alaska: "ak", arizona: "az", arkansas: "ar", california: "ca",
  colorado: "co", connecticut: "ct", delaware: "de", florida: "fl", georgia: "ga",
  hawaii: "hi", idaho: "id", illinois: "il", indiana: "in", iowa: "ia",
  kansas: "ks", kentucky: "ky", louisiana: "la", maine: "me", maryland: "md",
  massachusetts: "ma", michigan: "mi", minnesota: "mn", mississippi: "ms",
  missouri: "mo", montana: "mt", nebraska: "ne", nevada: "nv",
  "new hampshire": "nh", "new jersey": "nj", "new mexico": "nm", "new york": "ny",
  "north carolina": "nc", "north dakota": "nd", ohio: "oh", oklahoma: "ok",
  oregon: "or", pennsylvania: "pa", "rhode island": "ri", "south carolina": "sc",
  "south dakota": "sd", tennessee: "tn", texas: "tx", utah: "ut", vermont: "vt",
  virginia: "va", washington: "wa", "west virginia": "wv", wisconsin: "wi",
  wyoming: "wy", "district of columbia": "dc", "puerto rico": "pr",
};

/**
 * Longest name first, so "west virginia" is not matched as "virginia" and
 * "new york" is not lost to a bare "york". Undefined when the forum names no
 * state, which searches every jurisdiction rather than guessing one — answering
 * a Texas question with Wisconsin law and looking confident is worse than
 * searching broadly.
 */
export function stateCodeOf(forum: string): string | undefined {
  const text = forum.toLowerCase();
  const names = Object.keys(STATE_CODE).sort((a, b) => b.length - a.length);
  for (const name of names) {
    if (text.includes(name)) return STATE_CODE[name];
  }
  return undefined;
}

type Row = {
  act_id: string;
  citation: string | null;
  section_title: string | null;
  display_path: string | null;
  document_type: string;
  state: string;
  act_status: string;
  text: string;
  source_url: string | null;
  year: number | null;
  last_amended_year: number | null;
};

function notes(row: Row): SourceNote[] | undefined {
  const out: SourceNote[] = [];
  out.push({ label: "Jurisdiction", value: row.state.toUpperCase() });
  out.push({ label: "Status", value: row.act_status.replace(/_/g, " ") });
  if (row.last_amended_year) out.push({ label: "Last amended", value: String(row.last_amended_year) });
  else if (row.year) out.push({ label: "Edition", value: String(row.year) });
  // Said out loud on every result, because the difference between this and a
  // live repository is the difference between "the law" and "the law as at a
  // date", and a reader must not have to know which one they are looking at.
  out.push({
    label: "Currency",
    value: `Open US Law snapshot ${SNAPSHOT} — verify against the official source before relying on it`,
  });
  return out;
}

function toSource(row: Row): LegalSource {
  return {
    id: `oul-${row.act_id}`,
    provider: "openuslaw" as const,
    jurisdiction: "us" as const,
    type: row.document_type === "constitution" ? "statute" : "statute",
    title: row.section_title || row.citation || row.display_path || "State law provision",
    citation: row.citation || undefined,
    date: row.last_amended_year ? String(row.last_amended_year) : row.year ? String(row.year) : undefined,
    // The government's own page, never a compiler's mirror. A reader following a
    // citation needs the official copy.
    url: row.source_url || "https://huggingface.co/datasets/vaquill/open-us-law",
    excerpt: (row.text ?? "").trim().slice(0, PASSAGE_BUDGET.maxChars),
    meta: notes(row),
  };
}

const SELECT = `
  select act_id, citation, section_title, display_path, document_type, state,
         act_status, text, source_url, year, last_amended_year`;

/**
 * Two passes, precise first.
 *
 * An AND match over every query term is the high-precision pass, and when it
 * returns enough it is the better answer. But a lawyer's question rarely uses
 * the statute's vocabulary — measured, an AND search for "residential lease
 * security deposit refund" against Texas returned two results, neither of them
 * the governing section, because Chapter 92 says "dwelling" and "tenant" and
 * never says "residential lease". So a thin AND result is topped up from an OR
 * pass ranked by `ts_rank_cd`, which rewards sections matching more of the query
 * with the terms closer together.
 *
 * The OR pass is deliberately SECOND and deliberately capped. On its own it
 * matched 15,386 Texas sections for that query and surfaced refunding-bond
 * provisions above landlord-tenant law. It is a fallback for a query that would
 * otherwise return nothing, not the primary strategy.
 */
export async function searchUsStateLaw(
  query: string,
  forum = "",
  limit = 6,
): Promise<LegalSource[]> {
  const db = database();
  const state = stateCodeOf(forum);
  const terms = query
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter((t) => t.length > 2)
    .slice(0, 12);
  if (terms.length === 0) return [];

  const filters = [`snapshot_version = $1`, `act_status = $2`];
  const params: unknown[] = [SNAPSHOT, IN_FORCE];
  if (state) {
    params.push(state);
    filters.push(`state = $${params.length}`);
  }
  const where = filters.join(" and ");

  // Pass one: every term must appear.
  params.push(query.slice(0, 500));
  const andIdx = params.length;
  params.push(limit);
  const andRows = await db.query<Row>(
    `${SELECT}
       from open_us_law_sections,
            websearch_to_tsquery('english', $${andIdx}) q
      where ${where} and search_vector @@ q
      order by ts_rank_cd(search_vector, q, 32) desc
      limit $${params.length}`,
    params,
  );

  if (andRows.rows.length >= limit) return andRows.rows.map(toSource);

  // Pass two: any term, ranked. Normalisation flag 32 divides by (rank + 1),
  // which keeps a short on-point section from being buried by a long one that
  // repeats a query word many times.
  const seen = new Set(andRows.rows.map((r) => r.act_id));
  const orParams: unknown[] = [SNAPSHOT, IN_FORCE];
  if (state) orParams.push(state);
  orParams.push(terms.join(" | "));
  const orIdx = orParams.length;
  orParams.push(limit * 3);
  const orRows = await db.query<Row>(
    `${SELECT}
       from open_us_law_sections,
            to_tsquery('english', $${orIdx}) q
      where ${where} and search_vector @@ q
      order by ts_rank_cd(search_vector, q, 32) desc
      limit $${orParams.length}`,
    orParams,
  );

  const merged = [...andRows.rows];
  for (const row of orRows.rows) {
    if (merged.length >= limit) break;
    if (seen.has(row.act_id)) continue;
    seen.add(row.act_id);
    merged.push(row);
  }
  return merged.map(toSource);
}

/**
 * Does this state citation exist?
 *   true — resolved · false — no such provision · null — lookup unavailable
 *
 * Same contract as `resolveCfrNode`, `resolveUkNeutralCitation` and `resolveEcli`,
 * so the verifier can treat it identically — and unlike the Vaquill equivalent
 * this one is free, offline, and costs no credits per call, which is what makes
 * it safe to run on every state citation a model produces rather than a sample.
 *
 * A NEAR MISS RESOLVES TRUE, on purpose. A model that writes
 * "Tex. Prop. Code § 92.103" for "Tex. Property Code § 92.103" has cited a real
 * provision in a non-standard abbreviation. Returning false there would tell a
 * lawyer that good law is fabricated, which is the more damaging of the two
 * errors: a fabricated citation fails the moment anyone looks it up, while a
 * real one branded fake gets removed from an argument it belonged in. The
 * trigram threshold is high enough that a genuinely invented section number does
 * not clear it — verified against "Tex. Property Code § 99999.999".
 */
export async function resolveStateCitation(cite: string): Promise<boolean | null> {
  const trimmed = cite.trim();
  if (!trimmed) return null;
  const normalised = trimmed.toLowerCase().replace(/\s+/g, " ");
  try {
    const db = database();
    const exact = await db.query(
      `select 1 from open_us_law_sections
        where snapshot_version = $1 and (citation_norm = $2 or citation_short_norm = $2)
        limit 1`,
      [SNAPSHOT, normalised],
    );
    if (exact.rowCount) return true;

    const near = await db.query(
      `select 1 from open_us_law_sections
        where snapshot_version = $1 and citation_norm % $2
          and similarity(citation_norm, $2) > 0.75
        limit 1`,
      [SNAPSHOT, normalised],
    );
    return (near.rowCount ?? 0) > 0;
  } catch {
    // Unavailable is NOT "does not exist". The verifier distinguishes them, and
    // a database that is down must never read as a fabricated citation.
    return null;
  }
}

export function openUsLawConnected(): { connected: boolean; detail: string } {
  if (!process.env.DATABASE_URL) {
    return { connected: false, detail: "DATABASE_URL not configured" };
  }
  return {
    connected: true,
    detail: `Local corpus — Open US Law ${SNAPSHOT}: state statutes and constitutions (no regulations or court rules)`,
  };
}
