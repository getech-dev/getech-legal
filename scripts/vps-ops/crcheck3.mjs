import pg from 'pg';
const pool=new pg.Pool({connectionString:process.env.DATABASE_URL,application_name:'cr-check3'});
const r=await pool.query(`select crawl_run_id, count(*)::int n,
  count(*) filter (where stable_id like 'rule/%')::int rule_ids,
  count(*) filter (where stable_id like 'media/%')::int media_ids,
  min(retrieved_at) first_at
  from authority_raw_objects where source_id='us-tx-court-rules' group by 1 order by 2 desc`);
for(const x of r.rows) console.log(JSON.stringify(x));
const src=await pool.query("select id,adapter,history_note from authority_sources where id='us-tx-court-rules'");
console.log('source:',JSON.stringify(src.rows[0]));
const u=await pool.query("select stable_id,source_url from authority_raw_objects where source_id='us-tx-court-rules' and stable_id like 'media/%' limit 2");
for(const x of u.rows) console.log('media-row:',JSON.stringify(x));
await pool.end();
