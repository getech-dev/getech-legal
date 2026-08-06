import pg from "pg";
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
for (const sid of ["us-wi-executive-orders", "us-fl-statutes"]) {
  const t = await pool.query(
    `select count(*)::int n, count(distinct stable_id)::int ds, count(distinct sha256)::int dh,
            round(sum(byte_length)/1e6::numeric,1) mb from authority_raw_objects where source_id=$1`, [sid]);
  const s = await pool.query(`select adapter, automation_status from authority_sources where id=$1`, [sid]);
  const d = await pool.query(
    `select count(*)::int c from (select sha256 from authority_raw_objects where source_id=$1
       group by sha256 having count(distinct stable_id)>1) x`, [sid]);
  const ct = await pool.query(
    `select content_type, count(*)::int n from authority_raw_objects where source_id=$1 group by 1`, [sid]);
  console.log(`${sid}: ${JSON.stringify(t.rows[0])} src=${JSON.stringify(s.rows[0]||null)} cross_stable_dup_sha=${d.rows[0].c} ctypes=${JSON.stringify(ct.rows)}`);
}
await pool.end();
