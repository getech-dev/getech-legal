import pg from "pg";
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
const ids = ["us-az-ag-opinions","us-fl-session-laws","us-nv-nrs","us-ny-executive-orders",
  "us-ny-session-laws","us-or-ors","us-ri-statutes","us-sc-code","us-ny-court-rules","us-az-executive-orders"];
const r = await pool.query(
  `select s.id, s.adapter, s.automation_status, s.publisher, s.created_at,
          (select count(*)::int from authority_raw_objects o where o.source_id=s.id) rows
   from authority_sources s where s.id = any($1) order by s.created_at`, [ids]);
for (const x of r.rows) console.log(`${x.id} | adapter=${x.adapter} | status=${x.automation_status} | rows=${x.rows} | created=${x.created_at.toISOString()}`);
console.log("--- absent from authority_sources:", ids.filter(i => !r.rows.find(x => x.id === i)).join(", ") || "(none)");
await pool.end();
