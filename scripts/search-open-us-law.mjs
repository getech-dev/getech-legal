// Hybrid search over the Open US Law corpus: keyword, semantic, and the fusion
// of the two. Run it to compare all three on the same question.
//
// WHY HYBRID AND NOT EITHER ALONE.
//
// Keyword (Postgres full-text) is exact and cheap and it is the only thing that
// reliably finds a citation or a term of art — "§ 92.103", "forcible entry and
// detainer". Its failure is vocabulary: measured 2026-08-06, "residential lease
// security deposit refund" against Texas could not surface Tex. Property Code
// § 92.103 in the top six under any of six ranking strategies, because the
// governing chapter says "dwelling" and "tenant" and never says "residential".
//
// Semantic (pgvector) matches meaning, so it finds that section. Its failure is
// the mirror image: it has no special respect for an exact citation, and will
// happily rank a topically similar section above the one the user literally
// named.
//
// Reciprocal Rank Fusion combines them without needing the two scores to be
// comparable — which they are not, one being ts_rank_cd and the other cosine
// distance. Each engine votes with 1/(k + rank); a section both engines like
// beats one that either loves alone. k=60 is the standard constant and damps
// the difference between rank 1 and rank 2 so a single engine cannot dominate.
//
// The fused list is what a legal tool wants: an exact citation match cannot be
// lost by a semantic miss, and a paraphrased question still reaches the right
// law.
//
// Runs inside getech-authority-store (DATABASE_URL, VECTOR_DATABASE_URL,
// OPENAI_API_KEY).
//
// Usage:
//   node /app/search-open-us-law.mjs "security deposit refund" --state tx --mode all
import pg from "pg";

const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i > -1 && process.argv[i + 1] ? process.argv[i + 1] : d; };
const query = process.argv[2];
if (!query || query.startsWith("--")) {
  console.error('usage: search-open-us-law.mjs "<question>" [--state tx] [--type regulation] [--limit 5] [--mode all|keyword|semantic]');
  process.exit(1);
}
const STATE = arg("state", "");
const DOCTYPE = arg("type", "");
const LIMIT = Number(arg("limit", 5));
const MODE = arg("mode", "all");
const POOL = Math.max(LIMIT * 6, 30);   // candidates each engine contributes to the fusion

const required = (n) => process.env[n] || (() => { throw new Error(`${n} required`); })();
const src = new pg.Pool({ connectionString: required("DATABASE_URL"), application_name: "search-src" });
const vec = new pg.Pool({ connectionString: required("VECTOR_DATABASE_URL"), application_name: "search-vec" });

// Scraped rows carry snapshot_version 'scrape-<state>-<date>'; the published
// snapshot carries 'v2026.07'. Searching a single version — which is what the
// provider does today — makes every regulation and court rule invisible.
const VERSION_PREDICATE = `(snapshot_version = 'v2026.07' or snapshot_version like 'scrape-%')`;

function filters(params, prefix = "") {
  const out = [`${prefix}act_status = 'in_force'`, prefix ? VERSION_PREDICATE.replace(/snapshot_version/g, `${prefix}snapshot_version`) : VERSION_PREDICATE];
  if (STATE) { params.push(STATE); out.push(`${prefix}state = $${params.length}`); }
  if (DOCTYPE) { params.push(DOCTYPE); out.push(`${prefix}document_type = $${params.length}`); }
  return out.join(" and ");
}

async function keywordSearch() {
  const params = [];
  const where = filters(params);
  params.push(query.slice(0, 500));
  const qIdx = params.length;
  params.push(POOL);
  const { rows } = await src.query(
    `select act_id, citation, section_title, state, document_type,
            ts_rank_cd(search_vector, q, 32) as score
       from open_us_law_sections, websearch_to_tsquery('english', $${qIdx}) q
      where ${where} and search_vector @@ q
      order by score desc
      limit $${params.length}`, params);
  return rows;
}

/**
 * Citation resolution — the third leg, and the one that must never be lost.
 *
 * MEASURED 2026-08-06: searching the exact string "Fla. R. Civ. P. 1.041"
 * returned NOTHING from full-text and the wrong rules from the vector index,
 * for a rule that exists. Migration 009 builds search_vector from section_title
 * and text only, so the CITATION IS NOT IN THE FULL-TEXT INDEX. The title reads
 * "Rule 1.041. LIMITED APPEARANCE ATTORNEYS" — no "Fla", no "Civ" — and
 * websearch_to_tsquery ANDs its terms, so nothing matches.
 *
 * 009 built citation_norm and a trigram index precisely for this. Exact match
 * first, then trigram for the near-miss case a model actually produces
 * ("Tex. Prop. Code" for "Tex. Property Code"). Telling a user a real citation
 * does not exist is the more damaging error, because it discredits real law.
 *
 * An exact hit is a RESOLVED FACT, not a ranking opinion, so it is returned
 * ahead of the fused list rather than being voted on with everything else.
 */
async function citationSearch() {
  const norm = query.toLowerCase().replace(/\s+/g, " ").trim();
  const params = [];
  const where = filters(params);
  params.push(norm);
  const nIdx = params.length;
  params.push(LIMIT);

  const exact = await src.query(
    `select act_id, citation, section_title, state, document_type, 1.0 as sim, true as exact
       from open_us_law_sections
      where ${where} and (citation_norm = $${nIdx} or citation_short_norm = $${nIdx})
      limit $${params.length}`, params);
  if (exact.rows.length) return exact.rows;

  // Near miss. 0.45 is permissive enough to bridge an abbreviation change and
  // tight enough that ordinary prose questions match no citation at all.
  const p2 = [];
  const w2 = filters(p2);
  p2.push(norm);
  const n2 = p2.length;
  p2.push(LIMIT);
  const fuzzy = await src.query(
    `select act_id, citation, section_title, state, document_type,
            similarity(citation_norm, $${n2}) as sim, false as exact
       from open_us_law_sections
      where ${w2} and citation_norm % $${n2}
      order by sim desc
      limit $${p2.length}`, p2);
  return fuzzy.rows;
}

async function embedQuery() {
  const res = await fetch("https://api.openai.com/v1/embeddings", {
    method: "POST",
    headers: { Authorization: `Bearer ${required("OPENAI_API_KEY")}`, "Content-Type": "application/json" },
    body: JSON.stringify({ model: "text-embedding-3-small", input: query, dimensions: 512 }),
  });
  if (!res.ok) throw new Error(`embed failed HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
  return (await res.json()).data[0].embedding;
}

async function semanticSearch() {
  const embedding = await embedQuery();
  const params = [`[${embedding.join(",")}]`];
  const conds = ["act_status = 'in_force'"];
  if (STATE) { params.push(STATE); conds.push(`state = $${params.length}`); }
  if (DOCTYPE) { params.push(DOCTYPE); conds.push(`document_type = $${params.length}`); }
  params.push(POOL);

  // Filters are applied inside the vector DB so the ANN search never returns
  // repealed law or the wrong state and then discards it — with a filtered ANN
  // scan, post-filtering silently shrinks the result set instead.
  // hnsw.iterative_scan defaults to OFF, which starves a filtered search: the
  // index explores ef_search neighbours across all 2.07M vectors and only then
  // applies the state filter. Measured 2026-08-06 asking for 120 Texas
  // candidates: off -> 22, relaxed_order -> 120. SET LOCAL needs a transaction.
  const client = await vec.connect();
  let rows;
  try {
    await client.query("begin");
    await client.query("set local hnsw.iterative_scan = relaxed_order");
    await client.query(`set local hnsw.ef_search = ${Number(process.env.HNSW_EF_SEARCH || 100)}`);
    await client.query(`set local hnsw.max_scan_tuples = ${Number(process.env.HNSW_MAX_SCAN_TUPLES || 40000)}`);
    ({ rows } = await client.query(
      `select act_id, snapshot_version, state, document_type,
              embedding <=> $1::vector as distance
         from section_embeddings
        where ${conds.join(" and ")}
        order by embedding <=> $1::vector
        limit $${params.length}`, params));
    await client.query("commit");
  } catch (e) {
    await client.query("rollback").catch(() => {});
    throw e;
  } finally {
    client.release();
  }
  if (!rows.length) return [];

  // The vector DB holds no text; hydrate from the application database.
  const { rows: hydrated } = await src.query(
    `select act_id, citation, section_title, state, document_type
       from open_us_law_sections
      where act_id = any($1) and act_status = 'in_force'`, [rows.map((r) => r.act_id)]);
  const byId = new Map(hydrated.map((r) => [r.act_id, r]));
  return rows.map((r) => ({ ...byId.get(r.act_id), act_id: r.act_id, score: 1 - r.distance }))
             .filter((r) => r.citation !== undefined || r.section_title !== undefined);
}

/**
 * Weighted Reciprocal Rank Fusion. k=60 is the conventional constant.
 *
 * The OR pass is discounted rather than dropped: it is the floor that stops a
 * query returning nothing, and it is noisy enough (15,386 Texas matches for one
 * question, refunding-bond provisions above landlord-tenant law) that an equal
 * vote would import that noise into every result.
 */
const WEIGHT = { citation: 1, keyword: 1, semantic: 1, keywordOr: 0.4 };

function fuse(lists, k = 60) {
  const acc = new Map();
  for (const [engine, list] of Object.entries(lists)) {
    const w = WEIGHT[engine] ?? 1;
    list.forEach((row, i) => {
      const cur = acc.get(row.act_id) || { row, rrf: 0, ranks: {} };
      cur.rrf += w / (k + i + 1);
      cur.ranks[engine] = i + 1;
      if (!cur.row.citation && row.citation) cur.row = row;
      acc.set(row.act_id, cur);
    });
  }
  return [...acc.values()].sort((a, b) => b.rrf - a.rrf);
}

function show(title, rows, withRanks = false) {
  console.log(`\n=== ${title} ===`);
  if (!rows.length) return console.log("  (no results)");
  rows.slice(0, LIMIT).forEach((r, i) => {
    const row = r.row || r;
    const tag = `${row.state?.toUpperCase() || "?"}/${row.document_type || "?"}`;
    const where = withRanks ? `  [kw ${r.ranks.keyword ?? "-"} · sem ${r.ranks.semantic ?? "-"}]` : "";
    console.log(`  ${i + 1}. ${row.citation || row.act_id}  (${tag})${where}`);
    console.log(`     ${(row.section_title || "").slice(0, 96)}`);
  });
}

const t0 = Date.now();
// Concurrent, so latency is the slowest pass rather than the sum of all three.
const [citation, keyword, semantic] = await Promise.all([
  MODE === "all" || MODE === "citation" ? citationSearch() : [],
  MODE === "semantic" || MODE === "citation" ? [] : keywordSearch(),
  MODE === "keyword" || MODE === "citation" ? [] : semanticSearch(),
]);

console.log(`query: "${query}"${STATE ? `  state=${STATE}` : ""}${DOCTYPE ? `  type=${DOCTYPE}` : ""}  (${Date.now() - t0}ms)`);
if (MODE === "all" || MODE === "citation") {
  const exact = citation.some((r) => r.exact);
  show(`CITATION (${exact ? "exact" : citation.length ? "near-miss" : "none"})`, citation);
}
if (MODE !== "semantic" && MODE !== "citation") show("KEYWORD (full-text)", keyword);
if (MODE !== "keyword" && MODE !== "citation") show("SEMANTIC (pgvector)", semantic);
if (MODE === "all") {
  // An exact citation is a resolved fact and leads. Everything else is ranked.
  const exact = citation.filter((r) => r.exact);
  const fused = fuse({ citation: citation.filter((r) => !r.exact), keyword, semantic })
    .filter((r) => !exact.some((e) => e.act_id === r.act_id));
  if (exact.length) {
    console.log(`\n=== HYBRID (exact citation resolved, then fusion) ===`);
    exact.forEach((r) => console.log(`  ★ ${r.citation}  (${r.state.toUpperCase()}/${r.document_type})\n     ${(r.section_title || "").slice(0, 96)}`));
    show("  …then ranked", fused, true);
  } else {
    show("HYBRID (reciprocal rank fusion)", fused, true);
  }
}

await src.end();
await vec.end();
