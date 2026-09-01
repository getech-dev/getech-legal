// Open US Law: US STATE statutes and constitutions, held locally.
//
// This is the free replacement for the Vaquill commercial API, and the two are
// deliberately wired side by side so they can be compared on real questions
// before either is switched off. What it replaces, and what it does not:
//
//   statutes        2,038,247 sections, 53 jurisdictions   — replaced
//   constitutions       7,762 sections, 52 jurisdictions   — replaced
//   regulations       167,755 sections, 12 states          — partial, STALLED
//   court rules         7,413 rules,   7 states              — partial
//
// The regulation figure above was verified against the live table on
// 2026-08-18, and it corrects a long-stale claim here of "Minnesota only". The
// 12 states are WA VA OH WI MN MD ID NM SC KY ME CO. The sweep is not finished:
// it ran 6-7 August, was killed on Kansas (out of memory, zero rows, three
// attempts) and never resumed. Montana — the ARM this pilot's dev-23 asks for —
// was never queued and has no scraper; its rules live at rules.mt.gov behind an
// anti-bot portal, so loading them is net-new work, not a restart.
// The authoritative loaded-state list lives in state-regulation-coverage.ts.
//
// The published snapshot carries statutes and constitutions only. Regulations
// and court rules come from the Apache-2.0 scrapers run against the states' own
// portals and loaded under `scrape-<state>-<date>` — see
// docs/open-us-law-scraped-load.md. Coverage as at 2026-08-06 is above; the
// remaining 13 regulation states were still crawling. New Jersey court rules
// are permanently blocked behind an Incapsula challenge.
//
// COVERAGE IS PARTIAL, AND THAT IS THE DANGEROUS KIND OF GAP. A regulation
// question about a state that has not been scraped returns nothing, which reads
// like "no such regulation exists" rather than "not ingested". Until the sweep
// finishes, Vaquill cannot be switched off on the strength of this alone.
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

import { nyStoredCitationCandidate, nycStoredCitationCandidate } from "../us-state-citation";
import { database, vectorDatabase } from "@getech/database";
import type { LegalSource, SourceNote } from "../types";
import { PASSAGE_BUDGET } from "./query-terms";

/** The published snapshot this provider reads. Bump when a new one is promoted. */
const SNAPSHOT = process.env.OPEN_US_LAW_SNAPSHOT || "v2026.07";

/**
 * Which snapshot versions are in scope.
 *
 * The published parquet is one version (`v2026.07`). The scraped regulations and
 * court rules are one version PER STATE PER SCRAPE DATE
 * (`scrape-fl-2026-08-06`, `scrape-va-2026-08-07`, …), because a 14-state sweep
 * at polite pacing spans days and one flat label would misdate most of it.
 *
 * Matching a single version with `=` — which this provider did until
 * 2026-08-06 — made every regulation and court rule invisible: 20,292 rows
 * present in the table and unreachable by the application, returning an empty
 * result that reads exactly like "no such law exists". That is the
 * hallucination-by-omission failure MEMORY.md warns about, so the predicate is
 * a family match, not an equality.
 *
 * There is no risk of one section appearing twice: the loader deletes the whole
 * `scrape-%` family for a (state, document_type) before inserting, so only one
 * scrape version per state and corpus is ever present.
 */
const IN_SCOPE_VERSIONS = `(snapshot_version = $1 or snapshot_version like 'scrape-%')`;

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
// Snapshot v2026.07 contains a small number of demonstrably mislabelled rows.
// Overrides are citation-specific and require current official-source review;
// never broaden this to all long or non-empty `reserved` rows. Texas § 74.351
// was checked against the Legislature's current Chapter 74 text on 2026-08-11:
// the corpus holds the operative 120-day expert-report rule but marks it
// `reserved`. Remove this override after the next corrected snapshot.
const REVIEWED_STATUS_OVERRIDES = new Map<string, readonly string[]>([
  ["tex. civil practice and remedies code § 74.351", [IN_FORCE, "reserved"]],
]);

export function allowedStatusesForStateCitation(citation: string): readonly string[] {
  const candidates = stateCitationNormCandidates(citation);
  for (const candidate of candidates) {
    const override = REVIEWED_STATUS_OVERRIDES.get(candidate);
    if (override) return override;
  }
  return [IN_FORCE];
}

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
  return stateCodesOf(forum)[0];
}

/** Every state expressly named by a multi-forum matter, in textual order. */
export function stateCodesOf(forum: string): string[] {
  const text = forum.toLowerCase();
  const names = Object.keys(STATE_CODE).sort((a, b) => b.length - a.length);
  return names
    .filter((name) => text.includes(name))
    .sort((a, b) => text.indexOf(a) - text.indexOf(b))
    .map((name) => STATE_CODE[name])
    .filter((code, index, all) => all.indexOf(code) === index);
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

export function canonicalStateCitation(
  citation: string | null | undefined,
  sectionTitle: string | null | undefined,
): string | undefined {
  if (!citation) return undefined;
  // Some source datasets flatten a decimal subsection into the act id and
  // stored citation (for example Georgia 51-12-5.1 becomes 51-12-5-1), while
  // preserving the official number in section_title. Use that canonical title
  // number for display and downstream verification rather than emitting the
  // storage key as though it were the legal citation.
  const canonical = /§\s*([0-9A-Za-z.-]+)/.exec(sectionTitle ?? "")?.[1];
  const marker = citation.indexOf("§");
  return canonical && marker >= 0
    ? `${citation.slice(0, marker + 1)} ${canonical}`
    : citation;
}

function toSource(row: Row, excerptChars: number = PASSAGE_BUDGET.maxChars): LegalSource {
  const citation = canonicalStateCitation(row.citation, row.section_title);
  return {
    id: `oul-${row.act_id}`,
    provider: "openuslaw" as const,
    jurisdiction: "us" as const,
    // `SourceType` has no court-rule member, and this follows the convention
    // vaquill.ts:135 already set — REGULATION and STATE_RULES both present as
    // "regulation", statutes and constitutions as "statute". Keeping the same
    // mapping as the provider this replaces means citation formatting and
    // ranking behave identically across the switchover.
    // 'municipal-rule' is the Rules of the City of New York: promulgated by
    // city agencies under the Code, which is what a regulation is. The Code
    // itself ('municipal-code') is enacted legislation and stays a statute.
    type: row.document_type === "regulation" || row.document_type === "court-rule" ||
      row.document_type === "agency-guidance" || row.document_type === "municipal-rule"
      ? ("regulation" as const)
      : ("statute" as const),
    // GUIDANCE IS NOT LAW, AND THE MODEL HAS TO BE TOLD.
    //
    // A DHCR Operational Bulletin says how the agency will apply the Rent
    // Stabilization Code; a Fact Sheet explains it to the public. A court gives
    // such material weight, and a rent practitioner reaches for Bulletin 2024-2
    // on individual apartment improvements as readily as for RSC § 2522.4 —
    // but weight is not force.
    //
    // `SourceType` has three members and none of them is "guidance", so the
    // distinction is carried on precedentialStatus instead. That is not a
    // display nicety: precedentialStatus is one of the fields evidenceBlock
    // puts in front of the synthesis model, so the bulletin arrives already
    // marked. `meta` would NOT do — it is deliberately withheld from what the
    // model reads, so a bulletin routed through it would be indistinguishable
    // from the Code to the one reader who must not confuse them.
    precedentialStatus: row.document_type === "agency-guidance"
      ? "agency guidance — interpretive, not binding law"
      : undefined,
    title: row.section_title || citation || row.display_path || "State law provision",
    citation,
    date: row.last_amended_year ? String(row.last_amended_year) : row.year ? String(row.year) : undefined,
    // The government's own page, never a compiler's mirror. A reader following a
    // citation needs the official copy.
    url: row.source_url || "https://huggingface.co/datasets/vaquill/open-us-law",
    excerpt: (row.text ?? "").trim().slice(0, excerptChars),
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
/**
 * Resolve a query that IS a citation, before ranking anything.
 *
 * MEASURED 2026-08-06: the exact string "Fla. R. Civ. P. 1.041" returned NOTHING
 * from this provider, for a rule that exists in the corpus. Migration 009 builds
 * `search_vector` from `section_title` and `text` only — the CITATION IS NOT IN
 * THE FULL-TEXT INDEX. The stored title is "Rule 1.041. LIMITED APPEARANCE
 * ATTORNEYS": no "Fla", no "Civ", and `websearch_to_tsquery` ANDs its terms, so
 * nothing matched.
 *
 * 009 added `citation_norm` and a trigram index for exactly this. Exact match
 * first; then trigram, because the realistic failure is a model writing
 * "Tex. Prop. Code" for "Tex. Property Code", and answering "that citation does
 * not exist" is the more damaging error — it discredits real law.
 *
 * A resolved citation is a fact, not a ranking opinion, so it is returned ahead
 * of the ranked results rather than competing with them.
 */
type CitationRow = Row & { exactCitation: boolean };

export function stateCitationNormCandidates(citation: string): string[] {
  const norm = citation.toLowerCase().replace(/\s+/g, " ").trim();
  if (!norm) return [];
  const flattened = norm.replace(/(\d+-\d+-\d+)\.(\d+)\b/g, "$1-$2");
  // Open US Law uses the official California code abbreviations (for example
  // `Cal. LAB § 1102.5`), while lawyers and alignment models naturally write
  // `California Labor Code section 1102.5`. Resolve that ordinary long form as
  // the same citation instead of sending it through an expensive fuzzy scan.
  const californiaCode = norm
    .replace(/^california\b/, "cal.")
    .replace(/\blabor code\b/, "lab")
    .replace(/\bsection\b/, "§")
    .replace(/\s+/g, " ")
    .trim();
  // "§ 15.50(a)" and "§ 15.50" are the same provision. The corpus stores
  // sections, not subsections, so a lead that pinpoints the operative clause —
  // which is what a careful citation does — must not be the one that fails.
  // A citation written the way New York actually writes it, translated to the
  // key this corpus stores. Without it the state corpus is unreachable by its
  // own provisions' real citations.
  const nyStored = nyStoredCitationCandidate(citation) ?? nycStoredCitationCandidate(citation);
  const withoutSubsection = norm.replace(/(§\s*[\d.\-a-z]*\d)\s*(\([a-z0-9]+\)\s*)+$/i, "$1");
  return [...new Set([norm, flattened, californiaCode, withoutSubsection, ...(nyStored ? [nyStored] : [])])];
}

/**
 * The section number a citation pinpoints: "15.50" from "Tex. Bus. & Com. Code
 * § 15.50(a)". Undefined when the string carries no § at all.
 */
export function citedSectionNumber(citation: string): string | undefined {
  const match = /§+\s*([0-9][0-9a-z.\-]*)/i.exec(citation);
  if (!match) return undefined;
  // A trailing dot is punctuation ("§ 15.50."), not part of the number.
  return match[1].replace(/\.$/, "") || undefined;
}

/**
 * The state a citation announces, as the corpus itself spells it: "tex." from
 * "Tex. Bus. & Com. Code § 15.50".
 *
 * Read off the citation rather than looked up in a table of state
 * abbreviations, because the only prefix that matters is the one the corpus
 * actually stores, and the corpus is the authority on that. A citation that
 * opens with a number — Delaware's "6 Del. C. § 15-105" — announces no prefix,
 * and gets none rather than a guessed one.
 */
export function citationStatePrefix(citation: string): string | undefined {
  const first = citation.toLowerCase().trim().split(/\s+/)[0];
  return first && /^[a-z][a-z.]*\.$/.test(first) ? first : undefined;
}

async function resolveCitation(
  db: ReturnType<typeof database>,
  query: string,
  states: readonly string[],
  limit: number,
  allowedStatuses: readonly string[] = [IN_FORCE],
): Promise<CitationRow[]> {
  const norm = query.toLowerCase().replace(/\s+/g, " ").trim();
  // A whole sentence is never a citation; skip the probe rather than pay for it.
  if (!norm || norm.length > 120 || !/\d/.test(norm)) return [];

  const build = (match: string, order: string, value: unknown = norm) => {
    const params: unknown[] = [SNAPSHOT, allowedStatuses];
    const where = [IN_SCOPE_VERSIONS, `act_status = any($2::text[])`];
    if (states.length) { params.push(states); where.push(`state = any($${params.length}::text[])`); }
    params.push(value);
    const nIdx = params.length;
    params.push(limit);
    return {
      sql: `${SELECT} from open_us_law_sections
             where ${where.join(" and ")} and ${match.replace(/\$N/g, `$${nIdx}`)}
             ${order.replace(/\$N/g, `$${nIdx}`)}
             limit $${params.length}`,
      params,
    };
  };

  try {
    const exactValues = stateCitationNormCandidates(query);
    const exact = build(
      `(citation_norm = any($N::text[]) or citation_short_norm = any($N::text[]))`,
      "",
      exactValues,
    );
    const hit = await db.query<Row>(exact.sql, exact.params);
    if (hit.rows.length) return hit.rows.map((r) => ({ ...r, exactCitation: true }));

    // 0.45 bridges an abbreviation change without matching ordinary prose.
    const fuzzy = build(`citation_norm % $N`, `order by similarity(citation_norm, $N) desc`);
    const near = await db.query<Row>(fuzzy.sql, fuzzy.params);
    return near.rows.map((r) => ({ ...r, exactCitation: false }));
  } catch {
    // pg_trgm may be absent on an environment that has not run 009. Citation
    // resolution is then unavailable, which the other passes survive.
    return [];
  }
}

/**
 * One full-text pass.
 *
 * `and` requires every term (websearch_to_tsquery) — precise, and blind to any
 * vocabulary the question does not share with the statute.
 * `or` requires any term — the floor that stops a query returning nothing, and
 * noisy enough that PASS_WEIGHT discounts it.
 *
 * Normalisation flag 32 divides by (rank + 1), which keeps a short on-point
 * section from being buried by a long one that repeats a query word many times.
 */
async function lexicalPass(
  db: ReturnType<typeof database>,
  mode: "and" | "or",
  query: string,
  terms: string[],
  states: readonly string[],
  limit: number,
): Promise<Row[]> {
  if (mode === "or" && terms.length === 0) return [];
  const params: unknown[] = [SNAPSHOT, IN_FORCE];
  const where = [IN_SCOPE_VERSIONS, `act_status = $2`];
  if (states.length) { params.push(states); where.push(`state = any($${params.length}::text[])`); }

  params.push(mode === "and" ? query.slice(0, 500) : terms.join(" | "));
  const qIdx = params.length;
  params.push(limit);
  const toQuery = mode === "and"
    ? `websearch_to_tsquery('english', $${qIdx})`
    : `to_tsquery('english', $${qIdx})`;

  try {
    const { rows } = await db.query<Row>(
      `${SELECT}
         from open_us_law_sections, ${toQuery} q
        where ${where.join(" and ")} and search_vector @@ q
        order by ts_rank_cd(search_vector, q, 32) desc
        limit $${params.length}`,
      params,
    );
    return rows;
  } catch {
    // to_tsquery throws on syntax it cannot parse. One malformed pass must not
    // take down a search that the other passes can still answer.
    return [];
  }
}

/**
 * Query embeddings, memoised.
 *
 * The same questions recur — a research run reformulates around one issue, and
 * users of a legal tool ask the same things. Each hit saves a network round
 * trip on the critical path, which is worth far more than the fraction of a
 * penny it also saves. Bounded and insertion-ordered: Map preserves insertion
 * order, so evicting the first key is a true FIFO and cannot grow unbounded in
 * a long-lived process.
 */
const EMBED_CACHE = new Map<string, number[]>();
const EMBED_CACHE_MAX = 500;

async function embedQuery(query: string, apiKey: string): Promise<number[] | undefined> {
  const key = query.trim().toLowerCase().slice(0, 500);
  const hit = EMBED_CACHE.get(key);
  if (hit) return hit;

  const res = await fetch("https://api.openai.com/v1/embeddings", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: process.env.EMBED_MODEL || "text-embedding-3-small",
      input: query.slice(0, 8_000),
      // Must match what the corpus was embedded at, or the vectors are
      // meaningless. 512 is a Matryoshka prefix, not a separate model.
      dimensions: Number(process.env.EMBED_DIMS || 512),
    }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) return undefined;
  const embedding = (await res.json()).data[0].embedding as number[];

  if (EMBED_CACHE.size >= EMBED_CACHE_MAX) {
    const oldest = EMBED_CACHE.keys().next().value;
    if (oldest !== undefined) EMBED_CACHE.delete(oldest);
  }
  EMBED_CACHE.set(key, embedding);
  return embedding;
}

/**
 * Semantic pass over the pgvector sidecar.
 *
 * WHY IT EXISTS. Lexical search matches words, not meaning, and the gap is not
 * academic: measured 2026-08-06, "residential lease security deposit refund"
 * against Texas could not surface Tex. Property Code § 92.103 under any of six
 * ranking strategies, because Chapter 92 says "dwelling" and "tenant" and never
 * says "residential", while the commercial chapter carries more of the query in
 * its title and is the wrong law. Ranking cannot separate them.
 *
 * OPTIONAL BY DESIGN. Returns [] when the sidecar or the API key is absent, so
 * an environment without them still answers on citation and keyword rather than
 * failing. A search that silently returns nothing is the worst outcome for this
 * product, so every failure here is swallowed and logged, never thrown.
 */
async function semanticPass(
  db: ReturnType<typeof database>,
  query: string,
  states: readonly string[],
  limit: number,
): Promise<Row[]> {
  const vec = vectorDatabase();
  const apiKey = process.env.OPENAI_API_KEY;
  if (!vec || !apiKey) return [];

  try {
    const embedding = await embedQuery(query, apiKey);
    if (!embedding) return [];

    // Filters are applied INSIDE the vector database. Post-filtering an ANN
    // result silently shrinks it — the index returns its k nearest and then we
    // throw most away — so state and status must bound the search itself.
    const params: unknown[] = [`[${embedding.join(",")}]`, IN_FORCE];
    const conds = [`act_status = $2`];
    if (states.length) { params.push(states); conds.push(`state = any($${params.length}::text[])`); }
    params.push(limit * 3);

    // ITERATIVE SCAN IS NOT OPTIONAL HERE, AND ITS DEFAULT IS WRONG FOR US.
    //
    // An HNSW scan explores `ef_search` neighbours across the WHOLE index and
    // only then applies the WHERE clause. With 2.07M vectors spanning 53
    // jurisdictions, a single-state filter discards almost all of them, so the
    // query returns a fraction of the rows it asked for — silently, because
    // fewer results is not an error.
    //
    // Measured 2026-08-06, "residential lease security deposit refund" filtered
    // to Texas, asking for 120 candidates:
    //     hnsw.iterative_scan = off            ->  22 candidates
    //     hnsw.iterative_scan = relaxed_order  -> 120 candidates
    // `off` is pgvector's default, so every state-scoped semantic search was
    // running on a starved candidate set until this was set.
    //
    // relaxed_order rather than strict_order: strict guarantees perfect
    // distance ordering and costs materially more, and the results here are
    // re-ranked by RRF against two other passes anyway, so exact ANN order is
    // not what decides the answer.
    //
    // A dedicated client, because these are per-connection settings and a
    // pooled query could otherwise run on a connection that never saw them.
    // Wrapped in a transaction so SET LOCAL actually applies — outside one it
    // is a no-op that only emits a warning, which would leave the starvation
    // above silently unfixed.
    const client = await vec.connect();
    let hitRows: { act_id: string }[];
    try {
      await client.query("begin");
      await client.query(`set local hnsw.iterative_scan = relaxed_order`);
      await client.query(`set local hnsw.ef_search = ${Number(process.env.HNSW_EF_SEARCH || 100)}`);
      await client.query(`set local hnsw.max_scan_tuples = ${Number(process.env.HNSW_MAX_SCAN_TUPLES || 40000)}`);
      const hits = await client.query<{ act_id: string }>(
        `select act_id from section_embeddings
          where ${conds.join(" and ")}
          order by embedding <=> $1::vector
          limit $${params.length}`,
        params,
      );
      await client.query("commit");
      hitRows = hits.rows;
    } catch (error) {
      await client.query("rollback").catch(() => {});
      throw error;
    } finally {
      client.release();
    }
    if (!hitRows.length) return [];

    // The sidecar holds no text; hydrate from the application database and keep
    // the vector order, which is the ranking.
    const ids = hitRows.map((r) => r.act_id);
    const rows = await db.query<Row>(
      `${SELECT} from open_us_law_sections
        where act_id = any($3) and ${IN_SCOPE_VERSIONS} and act_status = $2`,
      [SNAPSHOT, IN_FORCE, ids],
    );
    const byId = new Map(rows.rows.map((r) => [r.act_id, r]));
    return ids.map((id) => byId.get(id)).filter((r): r is Row => Boolean(r));
  } catch {
    return [];
  }
}

/**
 * Reciprocal Rank Fusion. k=60 is the conventional constant.
 *
 * Used because the engines' scores are not comparable — ts_rank_cd against
 * cosine distance — so only their RANKS can be combined. A section both engines
 * like beats one that either loves alone, which is what stops a semantic near
 * miss from displacing an exact lexical hit and vice versa.
 */
function fuseByRank(lists: { rows: Row[]; weight: number }[], k = 60): Row[] {
  const scores = new Map<string, { row: Row; score: number }>();
  for (const { rows, weight } of lists) {
    rows.forEach((row, i) => {
      const cur = scores.get(row.act_id) ?? { row, score: 0 };
      cur.score += weight / (k + i + 1);
      scores.set(row.act_id, cur);
    });
  }
  return [...scores.values()].sort((a, b) => b.score - a.score).map((s) => s.row);
}

/**
 * How much each pass's opinion counts.
 *
 * Equal weights are the robust default for RRF and are right when the engines
 * are peers. These are not peers. The OR pass exists to stop a query returning
 * nothing at all — its own measurement records it matching 15,386 Texas
 * sections for one question and ranking refunding-bond provisions above
 * landlord-tenant law. Giving that an equal vote imports its noise into every
 * result. It is kept, because a thin answer is worse than a noisy one, and
 * discounted, because it is a floor and not a signal.
 *
 * AND and semantic are the two real opinions and are peers: one knows the
 * corpus's vocabulary, the other knows the question's meaning, and the whole
 * point of fusing them is that neither is reliably better than the other.
 */
const PASS_WEIGHT = { citation: 1, and: 1, semantic: 1, or: 0.4 } as const;

export async function searchUsStateLaw(
  query: string,
  forum = "",
  limit = 6,
): Promise<LegalSource[]> {
  const db = database();
  const states = stateCodesOf(forum);
  const terms = query
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter((t) => t.length > 2)
    .slice(0, 12);

  // Each pass contributes more candidates than the caller asked for, because
  // fusion can only choose among what it is given: a pass capped at `limit`
  // cannot lift its 7th result above another pass's 2nd, however good it is.
  const pool = limit * 4;

  /**
   * EVERY PASS RUNS, AND THEY RUN CONCURRENTLY.
   *
   * The earlier design returned as soon as the strict AND pass filled the
   * limit, and ran the passes one after another. Both were wrong.
   *
   * Skipping on a full AND result assumes term presence implies relevance. It
   * does not: the measurement this provider was built around had the AND pass
   * return results that did not include the governing section, because the
   * chapter that governs says "dwelling" and the question said "residential".
   * Six confident lexical hits are exactly the case where a semantic answer is
   * most valuable and was least likely to be consulted.
   *
   * Running them in series made latency the SUM of four round trips. In
   * parallel it is the slowest one — so the fused search is no slower than the
   * old sequential path that did less, and usually faster. The embedding call
   * costs about $0.0000004 per query at 512 dimensions; a million searches is
   * under a pound. Cost was never the reason to skip it.
   */
  const [resolved, andRows, orRows, semantic] = await Promise.all([
    resolveCitation(db, query, states, limit),
    lexicalPass(db, "and", query, terms, states, pool),
    lexicalPass(db, "or", query, terms, states, pool),
    semanticPass(db, query, states, pool),
  ]);

  // An exact citation is a resolved fact, not a ranking opinion — the user
  // named the provision, so it leads and no pass may displace it. A near miss
  // is only an opinion, so it goes into the fusion with the others.
  const exact = resolved.filter((r) => r.exactCitation);
  const near = resolved.filter((r) => !r.exactCitation);
  if (exact.length >= limit) return exact.slice(0, limit).map((row) => toSource(row));

  const ranked = fuseByRank([
    { rows: near, weight: PASS_WEIGHT.citation },
    { rows: andRows, weight: PASS_WEIGHT.and },
    { rows: orRows, weight: PASS_WEIGHT.or },
    { rows: semantic, weight: PASS_WEIGHT.semantic },
  ]);

  const merged: Row[] = [];
  const seen = new Set<string>();
  for (const row of [...exact, ...ranked]) {
    if (merged.length >= limit) break;
    if (seen.has(row.act_id)) continue;
    seen.add(row.act_id);
    merged.push(row);
  }
  return merged.map((row) => toSource(row));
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

/** Resolve a state provision directly by citation for the targeted lane. */
/**
 * The fallback: one provision, by its number, when the code's NAME did not match.
 *
 * WHY THIS EXISTS. The corpus spells codes three incompatible ways across the
 * three states loaded — "Tex. Business & Commerce Code", "N.Y. GBS Law",
 * "6 Del. C." — and only the Delaware form is what a lawyer writes. Everyone
 * else, every treatise, and every web page writes Bluebook: "Tex. Bus. & Com.
 * Code § 15.50". Exact matching therefore failed on the one lookup the state
 * corpus exists to serve, and the failure was silent: a governing statute we
 * hold, asked for by its correct citation, came back as nothing.
 *
 * An abbreviation table would fix Texas and could not fix New York, whose code
 * keys (GBS, CVP, PBH) appear nowhere in the data in long form. So this resolves
 * on the part of a citation that IS unambiguous — the section number — scoped to
 * the state the citation itself announces.
 *
 * AND IT REFUSES TO GUESS. New York has fourteen different § 340s: General
 * Business (the Donnelly Act), Vehicle and Traffic, Banking, Judiciary, and ten
 * more. Returning the most popular, or the first, would answer an antitrust
 * question with a traffic statute and look entirely confident doing it. So a
 * number that matches more than one provision resolves to nothing at all, which
 * the callers already know how to report. Measured on the loaded corpus, a
 * section number is unique for 88% of Texas provisions, 76% of New York's and
 * 59% of Delaware's; the rest keep failing, which is the correct outcome.
 */
async function fetchStateProvisionByNumber(
  db: ReturnType<typeof database>,
  citation: string,
  allowedStatuses: readonly string[],
): Promise<LegalSource | null> {
  const section = citedSectionNumber(citation);
  const prefix = citationStatePrefix(citation);
  if (!section || !prefix) return null;

  // Two rows are fetched to detect ambiguity. Asking for one would return a
  // provision and no way to know it was one of fourteen.
  const { rows } = await db.query<Row>(
    `${SELECT} from open_us_law_sections
      where ${IN_SCOPE_VERSIONS} and act_status = any($2::text[])
        -- Municipal code is enacted law, not agency regulation, and in New
        -- York City half of a housing matter lives in it: the Rent
        -- Stabilization Law is Admin Code § 26-501 et seq. Excluding it here
        -- would make every city provision unreachable by its own citation.
        -- Guidance is deliberately absent from this list. A bulletin carries a
        -- document number, not a section number, and resolving "§ 2522.4" onto
        -- Operational Bulletin 2024-2 would answer a request for the rule with
        -- the agency's commentary on it.
        and document_type in ('statute', 'municipal-code')
        and upper(section_number) = upper($3)
        and citation_norm like $4
      limit 2`,
    [SNAPSHOT, allowedStatuses, section, `${prefix}%`],
  );
  return rows.length === 1 ? toSource(rows[0], 20_000) : null;
}

export async function fetchStateProvision(citation: string): Promise<LegalSource | null> {
  const db = database();
  const statuses = allowedStatusesForStateCitation(citation);
  const rows = await resolveCitation(db, citation, [], 1, statuses);
  const exact = rows.find((row) => row.exactCitation);
  if (!exact) {
    try {
      const byNumber = await fetchStateProvisionByNumber(db, citation, statuses);
      if (byNumber) return byNumber;
    } catch {
      // A corpus that will not answer degrades this lookup, not the run.
    }
  }
  // Exact lawyer-supplied provisions need later subsections as evidence. Keep
  // search snippets compact, but do not truncate a directly resolved statute
  // before its exceptions, remedies or notice rules.
  return exact ? toSource(exact, 20_000) : null;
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
