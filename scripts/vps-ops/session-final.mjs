import pg from "pg";
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
const ids = ["us-az-ag-opinions","us-az-executive-orders","us-fl-session-laws","us-fl-statutes",
  "us-nv-nrs","us-ny-court-rules","us-ny-executive-orders","us-ny-session-laws","us-or-ors",
  "us-ri-statutes","us-sc-code","us-tx-court-rules","us-wi-executive-orders"];
const r = await pool.query(
  `select o.source_id, count(*)::int n, count(distinct o.stable_id)::int ds,
          count(distinct o.sha256)::int dh, round(sum(o.byte_length)/1e6::numeric,1) mb,
          s.adapter, s.automation_status
   from authority_raw_objects o join authority_sources s on s.id = o.source_id
   where o.source_id = any($1) group by 1,6,7 order by 1`, [ids]);
console.log("source_id                      rows  dstable   dsha      MB  adapter            status     A4");
for (const x of r.rows)
  console.log(`${x.source_id.padEnd(28)} ${String(x.n).padStart(5)} ${String(x.ds).padStart(7)} ${String(x.dh).padStart(7)} ${String(x.mb).padStart(8)}  ${String(x.adapter).padEnd(18)} ${String(x.automation_status).padEnd(10)} ${x.n===x.ds?"OK":"DUP"}`);
console.log("\nmissing from corpus:", ids.filter(i => !r.rows.find(x => x.source_id === i)).join(", ") || "(none)");
const cleared = await pool.query(`select id from authority_sources where automation_status='cleared' and id = any($1)`, [ids]);
console.log("self-certified 'cleared' among these (checklist D2):", cleared.rows.map(x=>x.id).join(", ") || "(none)");
await pool.end();
