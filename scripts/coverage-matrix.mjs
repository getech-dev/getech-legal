/**
 * Coverage matrix: jurisdictions x the six in-scope categories.
 *
 * Category 1 spans corpus_types constitution+statute; category 4 spans
 * session-law+register. Presence of a source is NOT completeness - a source
 * with zero objects, or one never count-verified against its publisher's
 * inventory, is reported as such rather than counted as done.
 */
import pg from "pg";

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, application_name: "coverage" });

const CATS = [
  ["Const/Statutes", ["constitution", "statute"]],
  ["Regulations", ["regulation"]],
  ["Court rules", ["court-rule"]],
  ["Session/Register", ["session-law", "register"]],
  ["Exec orders", ["executive-order"]],
  ["AG opinions", ["attorney-general-opinion"]],
];

const rows = await pool.query(
  `select s.jurisdiction, s.corpus_type, count(o.id)::int objects, coalesce(sum(o.byte_length),0)::bigint bytes
   from authority_sources s left join authority_raw_objects o on o.source_id = s.id
   group by 1,2 order by 1,2`);

const byJur = new Map();
for (const r of rows.rows) {
  if (!byJur.has(r.jurisdiction)) byJur.set(r.jurisdiction, new Map());
  const m = byJur.get(r.jurisdiction);
  m.set(r.corpus_type, (m.get(r.corpus_type) || 0) + r.objects);
}

const header = ["JUR  ", ...CATS.map(([n]) => n.padEnd(16))].join("");
console.log(header);
console.log("-".repeat(header.length));

let full = [], partial = [], counts = [];
for (const [jur, m] of [...byJur].sort()) {
  const cells = [];
  let have = 0;
  for (const [, types] of CATS) {
    const n = types.reduce((a, t) => a + (m.get(t) || 0), 0);
    const present = types.some((t) => m.has(t));
    if (n > 0) { have++; cells.push(String(n).padEnd(16)); }
    else if (present) cells.push("0 (empty)".padEnd(16));
    else cells.push("-".padEnd(16));
  }
  counts.push([jur, have]);
  console.log(jur.padEnd(5) + cells.join(""));
  if (have === 6) full.push(jur); else if (have > 0) partial.push(`${jur}(${have})`);
}

console.log();
console.log(`jurisdictions with ALL SIX categories populated: ${full.length}  ${full.join(", ") || "none"}`);
console.log(`partial: ${partial.join(", ")}`);
console.log(`total jurisdictions touched: ${byJur.size} of 51 target`);
const tot = await pool.query(`select count(*)::int objects, coalesce(sum(byte_length),0)::bigint bytes from authority_raw_objects`);
console.log(`corpus total: ${tot.rows[0].objects} objects, ${(Number(tot.rows[0].bytes) / 1e9).toFixed(2)} GB`);
await pool.end();
