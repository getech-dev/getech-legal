import pg from 'pg';
const pool=new pg.Pool({connectionString:process.env.DATABASE_URL,application_name:'cr-check2'});
const r=await pool.query("select left(sha256,8) sha, array_agg(stable_id order by stable_id) ids, array_agg(distinct crawl_run_id) runs from authority_raw_objects where source_id='us-tx-court-rules' group by 1 order by 1 limit 6");
for(const x of r.rows) console.log(JSON.stringify(x));
await pool.end();
