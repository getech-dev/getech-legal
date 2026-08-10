// Re-measure the canonical Texas failure against the corrected vector index.
//
// THE CASE. "residential lease security deposit refund", Texas. The governing
// section is Tex. Property Code § 92.103 ("Obligation to Refund"), Chapter 92 =
// residential. The trap is § 93.005 ("Obligation to Refund Security Deposit"),
// Chapter 93 = commercial — a better lexical match and the wrong law.
//
// WHY THIS IS BEING MEASURED AGAIN. The first measurement said § 92.103 ranked
// 44th and concluded the corpus lacked the residential/commercial distinction,
// implying a 21,354-chapter backfill. That conclusion was drawn on vectors that
// were later found to be truncated by batch index — every one of them invalid.
// A conclusion from corrupt data is not a conclusion.
//
// Reports the EXACT rank (brute-force, index disabled) as well as the ANN rank,
// so an ANN recall problem cannot be mistaken for a data problem again.
import pg from "pg";

const QUERY = "residential lease security deposit refund";
const TARGET = "Tex. Property Code § 92.103";
const TRAP = "Tex. Property Code § 93.005";

const required = (n) => process.env[n] || (() => { throw new Error(`${n} required`); })();
const src = new pg.Pool({ connectionString: required("DATABASE_URL") });
const vec = new pg.Pool({ connectionString: required("VECTOR_DATABASE_URL") });

const res = await fetch("https://api.openai.com/v1/embeddings", {
  method: "POST",
  headers: { Authorization: `Bearer ${required("OPENAI_API_KEY")}`, "Content-Type": "application/json" },
  body: JSON.stringify({ model: "text-embedding-3-small", input: QUERY, dimensions: 512 }),
});
const emb = `[${(await res.json()).data[0].embedding.join(",")}]`;

const idOf = async (cite) => (await src.query(
  `select act_id from open_us_law_sections where citation = $1 and snapshot_version = 'v2026.07'`, [cite])).rows[0]?.act_id;
const targetId = await idOf(TARGET);
const trapId = await idOf(TRAP);

const label = async (ids) => {
  const r = await src.query(
    `select act_id, citation, section_title from open_us_law_sections
      where act_id = any($1) and snapshot_version = 'v2026.07'`, [ids]);
  return new Map(r.rows.map((x) => [x.act_id, x]));
};

// ---- EXACT: brute force over every Texas vector, index disabled ------------
const c = await vec.connect();
await c.query("set enable_indexscan = off");
await c.query("set enable_bitmapscan = off");
const t0 = Date.now();
const exact = await c.query(
  `select act_id from section_embeddings
    where state = 'tx' and act_status = 'in_force'
    order by embedding <=> $1::vector`, [emb]);
const exactMs = Date.now() - t0;
c.release();

const exactIds = exact.rows.map((r) => r.act_id);
const exactRank = exactIds.indexOf(targetId) + 1;
const exactTrap = exactIds.indexOf(trapId) + 1;

// ---- ANN: what retrieval actually returns ---------------------------------
const c2 = await vec.connect();
await c2.query("begin");
await c2.query("set local hnsw.iterative_scan = relaxed_order");
await c2.query("set local hnsw.ef_search = 100");
await c2.query("set local hnsw.max_scan_tuples = 40000");
const ann = await c2.query(
  `select act_id from section_embeddings
    where state = 'tx' and act_status = 'in_force'
    order by embedding <=> $1::vector limit 120`, [emb]);
await c2.query("commit");
c2.release();
const annIds = ann.rows.map((r) => r.act_id);

const names = await label([...exactIds.slice(0, 10), targetId, trapId]);
const show = (id, i) => {
  const r = names.get(id);
  return `  ${String(i + 1).padStart(2)}. ${r?.citation || id}  ${(r?.section_title || "").slice(0, 54)}`;
};

console.log(`query: "${QUERY}"  (texas, ${exactIds.length} vectors, exact scan ${exactMs}ms)\n`);
console.log("EXACT top 10:");
exactIds.slice(0, 10).forEach((id, i) => console.log(show(id, i)));
console.log("");
console.log(`  ${TARGET}  exact rank: ${exactRank || "not found"}   ANN rank: ${annIds.indexOf(targetId) + 1 || "outside top 120"}`);
console.log(`  ${TRAP}  exact rank: ${exactTrap || "not found"}   ANN rank: ${annIds.indexOf(trapId) + 1 || "outside top 120"}`);
console.log("");
console.log(exactRank && exactRank <= 6
  ? `VERDICT: § 92.103 is in the top 6 (rank ${exactRank}). The canonical failure is FIXED — no chapter_name backfill needed for this case.`
  : `VERDICT: § 92.103 still ranks ${exactRank}. Not fixed by embedding alone.`);

await src.end();
await vec.end();
