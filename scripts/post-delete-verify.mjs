/** Post-deletion verification: no duplicate content anywhere, DE/TX counts correct. */
import pg from "pg";

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, application_name: "post-delete-verify" });

const dupes = await pool.query(
  `select source_id, count(*)::int objects, count(distinct sha256)::int shas
   from authority_raw_objects group by 1 having count(*) <> count(distinct sha256) order by 1`);
console.log(`sources still holding duplicate content: ${dupes.rowCount || "NONE"}`);
for (const r of dupes.rows) console.log("  ", JSON.stringify(r));

const counts = await pool.query(
  `select s.jurisdiction, s.id, count(o.id)::int n, coalesce(sum(o.byte_length),0)::bigint bytes
   from authority_sources s left join authority_raw_objects o on o.source_id = s.id
   where s.jurisdiction in ('us-tx','us-de','us-wa') group by 1,2 order by 1,2`);
let cur = "";
for (const r of counts.rows) {
  if (r.jurisdiction !== cur) { cur = r.jurisdiction; console.log(`\n== ${cur}`); }
  console.log(`   ${r.id.padEnd(26)} ${String(r.n).padStart(6)}  ${r.bytes}`);
}
await pool.end();
