// Measure retrieval quality against the labelled eval set.
//
// Reports THREE things, and the third is the one that decides architecture:
//
//   hit@1 / hit@3 / hit@10  — did the governing section reach the top N
//   recall@pool             — was it in the candidate pool AT ALL
//
// A reranker can only reorder what retrieval returned. If recall@pool is the
// ceiling, adding a reranker buys nothing and the fix belongs upstream — that
// is exactly what the California "landlord must give back the deposit" case
// showed, where the right section sat at rank 79 and never entered the pool.
//
// Compares: lexical only · hybrid (RRF) · hybrid + LLM reranker.
import pg from "pg";
import { readFileSync } from "node:fs";

const required = (n) => process.env[n] || (() => { throw new Error(`${n} required`); })();
const src = new pg.Pool({ connectionString: required("DATABASE_URL") });
const vec = new pg.Pool({ connectionString: required("VECTOR_DATABASE_URL") });
const KEY = required("OPENAI_API_KEY");
const RERANK_MODEL = process.env.RERANK_MODEL || "gpt-4.1-mini";
const POOL = Number(process.env.EVAL_POOL || 60);
const SET = JSON.parse(readFileSync(process.env.EVAL_SET || "/authority-store/eval-set.json", "utf8"));

async function api(url, body, tries = 5) {
  for (let a = 1; a <= tries; a++) {
    const r = await fetch(url, {
      method: "POST",
      headers: { Authorization: `Bearer ${KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(120_000),
    });
    if (r.ok) return r.json();
    const t = await r.text();
    if (/insufficient_quota/i.test(t)) throw new Error("FATAL_QUOTA");
    // The corpus embed is saturating the token budget; throttling is expected.
    if ((r.status === 429 || r.status >= 500) && a < tries) {
      await new Promise((s) => setTimeout(s, 6000 * a));
      continue;
    }
    throw new Error(`${r.status}: ${t.slice(0, 150)}`);
  }
}

const embed = async (t) =>
  (await api("https://api.openai.com/v1/embeddings",
    { model: "text-embedding-3-small", input: t, dimensions: 512 })).data[0].embedding;

async function semantic(query, state, limit) {
  const e = await embed(query);
  const c = await vec.connect();
  try {
    await c.query("begin");
    await c.query("set local hnsw.iterative_scan = relaxed_order");
    await c.query("set local hnsw.ef_search = 300");
    await c.query("set local hnsw.max_scan_tuples = 80000");
    const r = await c.query(
      `select act_id from section_embeddings
        where state = $1 and act_status = 'in_force'
        order by embedding <=> $2::vector limit $3`, [state, `[${e.join(",")}]`, limit]);
    await c.query("commit");
    return r.rows.map((x) => x.act_id);
  } finally { c.release(); }
}

async function lexical(query, state, limit, mode) {
  const terms = query.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/).filter((t) => t.length > 2).slice(0, 12);
  if (mode === "or" && !terms.length) return [];
  const q = mode === "and"
    ? `websearch_to_tsquery('english', $2)`
    : `to_tsquery('english', $2)`;
  const arg = mode === "and" ? query.slice(0, 400) : terms.join(" | ");
  try {
    const r = await src.query(
      `select act_id from open_us_law_sections, ${q} tsq
        where snapshot_version = 'v2026.07' and act_status = 'in_force'
          and state = $1 and search_vector @@ tsq
        order by ts_rank_cd(search_vector, tsq, 32) desc limit $3`, [state, arg, limit]);
    return r.rows.map((x) => x.act_id);
  } catch { return []; }
}

function rrf(lists, k = 60) {
  const s = new Map();
  for (const { ids, w } of lists)
    ids.forEach((id, i) => s.set(id, (s.get(id) || 0) + w / (k + i + 1)));
  return [...s.entries()].sort((a, b) => b[1] - a[1]).map(([id]) => id);
}

async function rerank(query, ids) {
  if (!ids.length) return ids;
  const rows = (await src.query(
    `select act_id, citation, text from open_us_law_sections
      where act_id = any($1) and snapshot_version = 'v2026.07'`, [ids])).rows;
  const byId = new Map(rows.map((r) => [r.act_id, r]));
  const cands = ids.map((id) => byId.get(id)).filter(Boolean);

  const listing = cands.map((c, i) =>
    `[${i}] ${c.citation}\n${(c.text || "").replace(/\s+/g, " ").slice(0, 500)}`).join("\n\n");
  const body = {
    model: RERANK_MODEL, temperature: 0,
    response_format: { type: "json_object" },
    messages: [{ role: "user", content:
`Rank statutory sections for a client's question.

QUESTION: ${query}

Score each 0-10 for whether it GOVERNS this question, not whether it shares a
topic. Honour scope and exclusions: a section applying to "other than
residential property" does NOT govern a residential question however similar its
wording. Operative rules outrank passing mentions.

Reply with ONLY this json object: {"scores":[{"i":0,"score":7}]}

${listing}` }],
  };
  const t0 = Date.now();
  const resp = await api("https://api.openai.com/v1/chat/completions", body);
  RERANK_MS.push(Date.now() - t0);
  if (resp.usage) { RERANK_IN.push(resp.usage.prompt_tokens); RERANK_OUT.push(resp.usage.completion_tokens); }
  const raw = resp.choices[0].message.content;
  const arr = JSON.parse(raw)?.scores;
  if (!Array.isArray(arr)) return ids;
  const score = new Map(arr.map((x) => [Number(x.i), Number(x.score)]));
  return cands
    .map((c, i) => ({ id: c.act_id, s: score.get(i) ?? -1 }))
    .sort((a, b) => b.s - a.s)
    .map((x) => x.id);
}

const rankIn = (ids, target) => { const i = ids.indexOf(target); return i < 0 ? null : i + 1; };
const RERANK_MS = [], RERANK_IN = [], RERANK_OUT = [];
const stats = { lexical: [], hybrid: [], reranked: [], recall: [] };

for (const [n, item] of SET.entries()) {
  try {
    const [sem, andIds, orIds] = await Promise.all([
      semantic(item.question, item.state, POOL),
      lexical(item.question, item.state, POOL, "and"),
      lexical(item.question, item.state, POOL, "or"),
    ]);
    const lex = rrf([{ ids: andIds, w: 1 }, { ids: orIds, w: 0.4 }]);
    const hyb = rrf([{ ids: andIds, w: 1 }, { ids: orIds, w: 0.4 }, { ids: sem, w: 1 }]);
    const pool = hyb.slice(0, POOL);
    const rer = await rerank(item.question, pool);

    stats.lexical.push(rankIn(lex, item.expected_act_id));
    stats.hybrid.push(rankIn(hyb, item.expected_act_id));
    stats.reranked.push(rankIn(rer, item.expected_act_id));
    stats.recall.push(pool.includes(item.expected_act_id));
    process.stdout.write(`\r  ${n + 1}/${SET.length}`);
  } catch (e) {
    if (String(e).includes("FATAL_QUOTA")) { console.log("\nQUOTA EXHAUSTED — stopping"); break; }
    console.log(`\n  skip: ${String(e).slice(0, 90)}`);
  }
}

const pct = (rs, k) => `${(100 * rs.filter((r) => r && r <= k).length / rs.length).toFixed(0)}%`;
const n = stats.hybrid.length;
console.log(`\n\nEvaluated ${n} queries (candidate pool ${POOL})\n`);
console.log("                 hit@1   hit@3   hit@10");
for (const k of ["lexical", "hybrid", "reranked"]) {
  console.log(`  ${k.padEnd(12)} ${pct(stats[k], 1).padStart(5)}   ${pct(stats[k], 3).padStart(5)}   ${pct(stats[k], 10).padStart(6)}`);
}
console.log(`\n  recall@${POOL} (was the right section in the pool at all): ` +
  `${(100 * stats.recall.filter(Boolean).length / stats.recall.length).toFixed(0)}%`);
console.log("  ^ this is the CEILING for any reranker.");
const avg = a => a.length ? a.reduce((x,y)=>x+y,0)/a.length : 0;
console.log(`
RERANKER COST/LATENCY over ${RERANK_MS.length} calls (pool ${POOL}):`);
console.log(`  latency  avg ${avg(RERANK_MS).toFixed(0)}ms   max ${Math.max(...RERANK_MS,0)}ms`);
console.log(`  tokens   in ${avg(RERANK_IN).toFixed(0)}  out ${avg(RERANK_OUT).toFixed(0)} per query`);

await src.end();
await vec.end();
