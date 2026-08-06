import pg from "pg";
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
const ids = ["us-az-ag-opinions","us-az-executive-orders","us-fl-session-laws","us-nv-nrs",
  "us-ny-executive-orders","us-ny-session-laws","us-or-ors","us-ri-statutes","us-sc-code",
  "us-ny-court-rules","us-tx-court-rules"];
const r = await pool.query(
  `select source_id, count(*)::int n, count(distinct stable_id)::int ds, count(distinct sha256)::int dh,
          round(sum(byte_length)/1e6::numeric,1) mb
   from authority_raw_objects where source_id = any($1) group by 1 order by 1`, [ids]);
console.log("source_id                    rows  distinct_stable  distinct_sha   MB   A4_ok");
for (const x of r.rows)
  console.log(`${x.source_id.padEnd(28)} ${String(x.n).padStart(4)}  ${String(x.ds).padStart(14)}  ${String(x.dh).padStart(12)}  ${String(x.mb).padStart(6)}   ${x.n===x.ds ? "OK" : "DUPLICATE"}`);
await pool.end();
