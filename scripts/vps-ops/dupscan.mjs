import pg from 'pg';
const pool=new pg.Pool({connectionString:process.env.DATABASE_URL,application_name:'dup-scan'});
const r=await pool.query(`select source_id, count(*)::int objects, count(distinct sha256)::int distinct_sha,
   count(*)-count(distinct sha256) as dupe_content
   from authority_raw_objects group by 1 having count(*)<>count(distinct sha256) order by 4 desc`);
console.log('== sources where object count exceeds distinct content ==');
if(!r.rowCount) console.log('  none');
for(const x of r.rows) console.log('  ',JSON.stringify(x));
const runs=await pool.query(`select source_id, count(*)::int runs from authority_crawl_runs
   where started_at > now() - interval '12 hours' group by 1 having count(*)>1 order by 2 desc`);
console.log('== sources with >1 crawl run in last 12h ==');
for(const x of runs.rows) console.log('  ',JSON.stringify(x));
await pool.end();
