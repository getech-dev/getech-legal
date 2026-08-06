import pg from 'pg';
const pool=new pg.Pool({connectionString:process.env.DATABASE_URL,application_name:'ny-check'});
const o=await pool.query("select source_id,count(*)::int n,sum(byte_length)::bigint b from authority_raw_objects where source_id like 'us-ny%' group by 1");
console.log('NY objects:',JSON.stringify(o.rows));
const r=await pool.query("select source_id,status,artifacts_planned,artifacts_downloaded,artifacts_unchanged,checkpoint from authority_crawl_runs where source_id like 'us-ny%' order by started_at");
console.log('NY runs:',JSON.stringify(r.rows));
await pool.end();
