import pg from 'pg';
const pool=new pg.Pool({connectionString:process.env.DATABASE_URL,application_name:'wa-detail'});
const runs=await pool.query(`select source_id,id,status,run_kind,artifacts_planned,artifacts_downloaded,artifacts_unchanged,started_at::date,finished_at::date,checkpoint
 from authority_crawl_runs where source_id like 'us-wa%' order by source_id,id`);
console.log('== WA crawl runs'); for(const r of runs.rows) console.log(JSON.stringify(r));
const rcw=await pool.query("select source_id,stable_id,byte_length,content_type,source_url from authority_raw_objects where source_id in ('us-wa-rcw') order by stable_id limit 5");
console.log('\n== us-wa-rcw objects'); for(const r of rcw.rows) console.log(JSON.stringify(r));
const src=await pool.query("select id,official_url,publisher,history_note,cadence from authority_sources where id in ('us-wa-rcw','us-wa-register','us-wa-session-laws')");
console.log('\n== source notes'); for(const r of src.rows) console.log(JSON.stringify(r));
await pool.end();
