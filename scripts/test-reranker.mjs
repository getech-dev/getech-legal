// Does a cross-encoder reranker fix the residential/commercial confusion?
//
// THE PROBLEM IT TARGETS. Bi-encoder embeddings score a query and a section
// independently and compare the two vectors, so they never read the two
// together and handle NEGATION badly. Measured 2026-08-07 on California:
// Cal. Civ. Code § 1950.7 governs deposits for "other than residential
// property" — commercial — and outranked § 1950.5, the residential section, on
// every phrasing tried, including one that said "residential tenant of a
// dwelling". Both sections sit in the SAME chapter, so chapter_name could not
// have separated them; the distinction is a negation the embedding flattens.
//
// A reranker reads the query and the candidate TOGETHER and can act on
// "other than residential". This measures whether it actually does.
//
// Retrieval is unchanged: embeddings still supply the candidates (recall), the
// reranker only re-orders them (precision).
import pg from "pg";

const required = (n) => process.env[n] || (() => { throw new Error(`${n} required`); })();
const src = new pg.Pool({ connectionString: required("DATABASE_URL") });
const vec = new pg.Pool({ connectionString: required("VECTOR_DATABASE_URL") });
const KEY = required("OPENAI_API_KEY");
const MODEL = process.env.RERANK_MODEL || "gpt-4.1-mini";
const STATE = process.env.TEST_STATE || "ca";
const POOL = Number(process.env.RERANK_POOL || 20);

const QUERIES = [
  "residential lease security deposit refund",
  "landlord must give back the deposit after tenant moves out",
  "return of security deposit to a residential tenant of a dwelling",
];
const TARGET = "1950.5";  // residential — the right answer
const TRAP = "1950.7";    // commercial — the wrong one that keeps winning

async function embed(text) {
  const r = await fetch("https://api.openai.com/v1/embeddings", {
    method: "POST",
    headers: { Authorization: `Bearer ${KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ model: "text-embedding-3-small", input: text, dimensions: 512 }),
  });
  if (!r.ok) throw new Error(`embed ${r.status}: ${(await r.text()).slice(0, 160)}`);
  return (await r.json()).data[0].embedding;
}

/** Score each candidate 0-10 for whether it GOVERNS the question. */
async function rerank(query, candidates) {
  const listing = candidates.map((c, i) =>
    `[${i}] ${c.citation}\n${(c.text || "").replace(/\s+/g, " ").slice(0, 700)}`).join("\n\n");

  const prompt =
`You are ranking statutory sections for a lawyer's research question.

QUESTION: ${query}

Score each section 0-10 for whether it GOVERNS this question — not whether it is
merely on a similar topic. Pay close attention to scope and exclusions: a section
that applies to "other than residential property" does NOT govern a residential
question, however similar its wording. A section stating the operative rule
scores higher than one that merely mentions the subject.

Reply with ONLY this JSON object, one entry per section:
{"scores":[{"i":0,"score":7},{"i":1,"score":2}]}

${listing}`;

  const r = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: { Authorization: `Bearer ${KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: MODEL,
      messages: [{ role: "user", content: prompt }],
      temperature: 0,
      response_format: { type: "json_object" },
    }),
  });
  if (!r.ok) throw new Error(`rerank ${r.status}: ${(await r.text()).slice(0, 200)}`);
  const raw = (await r.json()).choices?.[0]?.message?.content;
  if (!raw) throw new Error("reranker returned empty content");
  let parsed;
  try { parsed = JSON.parse(raw); }
  catch { throw new Error(`reranker returned non-JSON: ${String(raw).slice(0, 200)}`); }
  const arr = Array.isArray(parsed)
    ? parsed
    : (parsed?.scores || parsed?.results || Object.values(parsed || {}).find(Array.isArray));
  if (!Array.isArray(arr)) throw new Error(`no score array in: ${String(raw).slice(0, 200)}`);
  const byIdx = new Map(arr.map((x) => [Number(x.i), Number(x.score)]));
  return candidates
    .map((c, i) => ({ ...c, score: byIdx.get(i) ?? -1 }))
    .sort((a, b) => b.score - a.score);
}

const rankOf = (list, suffix) => {
  const i = list.findIndex((c) => c.act_id.endsWith(`_S${suffix}`));
  return i < 0 ? null : i + 1;
};

for (const query of QUERIES) {
  const e = await embed(query);
  const c = await vec.connect();
  await c.query("begin");
  await c.query("set local hnsw.iterative_scan = relaxed_order");
  await c.query("set local hnsw.ef_search = 200");
  await c.query("set local hnsw.max_scan_tuples = 60000");
  const hits = await c.query(
    `select act_id from section_embeddings
      where state = $1 and act_status = 'in_force'
      order by embedding <=> $2::vector limit $3`, [STATE, `[${e.join(",")}]`, POOL]);
  await c.query("commit");
  c.release();

  const ids = hits.rows.map((r) => r.act_id);
  const rows = (await src.query(
    `select act_id, citation, section_title, text from open_us_law_sections
      where act_id = any($1) and snapshot_version = 'v2026.07'`, [ids])).rows;
  const byId = new Map(rows.map((r) => [r.act_id, r]));
  const before = ids.map((id) => byId.get(id)).filter(Boolean);

  const after = await rerank(query, before);

  console.log(`\n"${query}"`);
  console.log(`  BEFORE  §${TARGET}: ${rankOf(before, TARGET) ?? "-"}   §${TRAP}: ${rankOf(before, TRAP) ?? "-"}`);
  console.log(`  AFTER   §${TARGET}: ${rankOf(after, TARGET) ?? "-"}   §${TRAP}: ${rankOf(after, TRAP) ?? "-"}`);
  console.log("  reranked top 3:");
  after.slice(0, 3).forEach((x, i) => console.log(`    ${i + 1}. ${x.citation}  (score ${x.score})`));
}

await src.end();
await vec.end();
